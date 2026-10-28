#!/usr/bin/env node
/**
 * Проверка защиты ai-proxy на задеплоенном проекте.
 *
 *   node scripts/check-ai-guard.mjs
 *   node scripts/check-ai-guard.mjs --url https://<ref>.supabase.co --anon <anon-key>
 *
 * Без аргументов URL и anon-ключ берутся из .env (VITE_SUPABASE_URL /
 * VITE_SUPABASE_PUBLISHABLE_KEY). Скрипт ничего не генерирует: он проверяет,
 * что платный вызов без страницы сайта и без паспорта устройства отбивается,
 * а с ними — доходит до проверки модели (то есть гейт пропустил).
 *
 * Коды: 0 — защита на месте, 1 — что-то не так, 2 — нет конфигурации.
 */
import { readFileSync } from 'node:fs';

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function readEnvFile(file) {
  try {
    const out = {};
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!m) continue;
      out[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
    return out;
  } catch {
    return {};
  }
}

const env = { ...readEnvFile('.env'), ...readEnvFile('.env.local') };
const base = (arg('url') || env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
const anon =
  arg('anon') || env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_ANON_KEY || '';

if (!base || !anon) {
  console.error('Нет VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY. Задай .env или --url/--anon.');
  process.exit(2);
}

const url = `${base}/functions/v1/ai-proxy`;
const origin = 'http://localhost:5173';

async function call(headers) {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${anon}`,
      ...headers,
    },
    body: JSON.stringify({
      modelId: 'guard-check-does-not-exist',
      messages: [{ role: 'user', content: 'ping' }],
    }),
  });
  const text = await res.text().catch(() => '');
  let body = text;
  try {
    body = JSON.stringify(JSON.parse(text));
  } catch {
    /* не JSON — оставляем как есть */
  }
  return { status: res.status, body };
}

const results = [];
function record(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? '✓' : '✗'} ${name} — ${detail}`);
}

const noHeaders = await call({});
record(
  'Без браузерных заголовков (curl)',
  noHeaders.status === 403,
  `HTTP ${noHeaders.status} ${noHeaders.body.slice(0, 120)}`,
);

const noDevice = await call({ Origin: origin });
record(
  'Origin есть, x-device-key нет',
  noDevice.status === 400,
  `HTTP ${noDevice.status} ${noDevice.body.slice(0, 120)}`,
);

const withDevice = await call({ Origin: origin, 'x-device-key': 'dk_guard_check_0001' });
// Гейт пропустил, если отказ пришёл не от него: 403 «Model is not allowed»
// и 429 «лимит» — нормальный результат, 503 — гейт есть, но миграции нет.
const rejectedByGate = /страниц сайта|x-device-key/.test(withDevice.body);
const gatePassed = withDevice.status !== 400 && !rejectedByGate;
record(
  'Origin + x-device-key (гейт пропустил)',
  gatePassed,
  `HTTP ${withDevice.status} ${withDevice.body.slice(0, 120)}`,
);

if (withDevice.status === 503) {
  console.log('\n⚠ 503 — похоже, миграция ai_usage не применена: гейт включён, но БД его не знает.');
}

const failed = results.filter((r) => !r.ok);
console.log(
  failed.length === 0
    ? '\nЗащита на месте: платный вызов без страницы сайта и без паспорта устройства не проходит.'
    : `\nНе прошло проверок: ${failed.length}. Проверь деплой ai-proxy и миграцию ai_usage.`,
);
process.exit(failed.length === 0 ? 0 : 1);
