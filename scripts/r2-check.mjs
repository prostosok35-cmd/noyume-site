#!/usr/bin/env node
/**
 * Проверка ключей Cloudflare R2 без единой внешней зависимости.
 *
 *   node scripts/r2-check.mjs
 *
 * Читает supabase/.env.r2 (файл в .gitignore) и проверяет три вещи:
 *   1. ключ вообще принимается — PUT тестового объекта (SigV4, регион auto);
 *   2. объект читается по публичному адресу R2_PUBLIC_URL;
 *   3. ключ умеет удалять — DELETE этого же объекта.
 *
 * Значения ключей скрипт никогда не печатает: только имена переменных,
 * HTTP-коды и тело ответа R2 при ошибке.
 *
 * Коды: 0 — всё работает, 1 — что-то не так, 2 — файл с ключами не заполнен.
 */
import { createHash, createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';

const ENV_FILE = 'supabase/.env.r2';

const REQUIRED = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET', 'R2_PUBLIC_URL'];

function readEnvFile(file) {
  try {
    const out = {};
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (!m) continue;
      const value = m[2].replace(/^['"]|['"]$/g, '').trim();
      if (value) out[m[1]] = value;
    }
    return out;
  } catch {
    return {};
  }
}

const env = readEnvFile(ENV_FILE);
const missing = REQUIRED.filter((name) => !env[name]);

if (missing.length > 0) {
  console.error(`Заполни ${ENV_FILE}: пусто → ${missing.join(', ')}`);
  process.exit(2);
}

const accountId = env.R2_ACCOUNT_ID;
const bucket = env.R2_BUCKET;

// Маска ключа: по ней можно сверить Access Key ID со списком токенов в Cloudflare.
const mask = (v) => (v.length <= 12 ? 'короткий!' : `${v.slice(0, 6)}…${v.slice(-6)} (${v.length})`);
console.log(`бакет: ${bucket}`);
console.log(`access key id: ${mask(env.R2_ACCESS_KEY_ID)}`);
const publicUrl = env.R2_PUBLIC_URL.replace(/\/+$/, '');
const host = `${accountId}.r2.cloudflarestorage.com`;

const sha256Hex = (data) => createHash('sha256').update(data).digest('hex');
const hmac = (key, data) => createHmac('sha256', key).update(data).digest();

/** Подпись запроса SigV4 для S3: R2 использует регион "auto". */
function sign(method, key, body = '') {
  const now = new Date();
  const amzDate = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(body);
  // В подпись входит путь ЦЕЛИКОМ, вместе с бакетом: /<bucket>/<key>.
  const canonicalUri = '/' + [bucket, ...key.split('/')].map(encodeURIComponent).join('/');
  const canonicalHeaders =
    `host:${host}\n` + `x-amz-content-sha256:${payloadHash}\n` + `x-amz-date:${amzDate}\n`;
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
  const canonicalRequest = [method, canonicalUri, '', canonicalHeaders, signedHeaders, payloadHash].join('\n');

  const scope = `${dateStamp}/auto/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonicalRequest)].join('\n');

  let signingKey = hmac(`AWS4${env.R2_SECRET_ACCESS_KEY}`, dateStamp);
  signingKey = hmac(signingKey, 'auto');
  signingKey = hmac(signingKey, 's3');
  signingKey = hmac(signingKey, 'aws4_request');
  const signature = createHmac('sha256', signingKey).update(stringToSign).digest('hex');

  return {
    url: `https://${host}/${bucket}/${key}`,
    headers: {
      'x-amz-date': amzDate,
      'x-amz-content-sha256': payloadHash,
      Authorization:
        `AWS4-HMAC-SHA256 Credential=${env.R2_ACCESS_KEY_ID}/${scope}, ` +
        `SignedHeaders=${signedHeaders}, Signature=${signature}`,
    },
  };
}

const results = [];
function record(name, ok, detail) {
  results.push({ name, ok });
  console.log(`${ok ? '✓' : '✗'} ${name} — ${detail}`);
}

const key = `_check/ping-${Date.now()}.txt`;
const body = 'ok';

const put = sign('PUT', key, body);
const putRes = await fetch(put.url, { method: 'PUT', headers: put.headers, body });
record('Запись в бакет (ключ принят)', putRes.ok, `HTTP ${putRes.status} ${putRes.ok ? '' : (await putRes.text()).slice(0, 200)}`);

if (putRes.ok) {
  const pubRes = await fetch(`${publicUrl}/${key}`);
  const text = await pubRes.text().catch(() => '');
  record(
    'Чтение по публичному адресу',
    pubRes.ok && text === body,
    `HTTP ${pubRes.status} ${pubRes.ok ? '' : 'проверь Public access → R2.dev subdomain'}`,
  );

  const del = sign('DELETE', key);
  const delRes = await fetch(del.url, { method: 'DELETE', headers: del.headers });
  record('Удаление объекта', delRes.ok, `HTTP ${delRes.status}`);
} else {
  console.log('\nДальше проверять нет смысла: сначала ключ должен пройти запись.');
  console.log('Если 403 — у токена нет права Object Read & Write или он выдан на другой бакет.');
}

const failed = results.filter((r) => !r.ok);
console.log(
  failed.length === 0
    ? '\nR2 готов: писать, читать публично и удалять можно. Тестовый объект убран за собой.'
    : `\nНе прошло проверок: ${failed.length}.`,
);
process.exit(failed.length === 0 ? 0 : 1);
