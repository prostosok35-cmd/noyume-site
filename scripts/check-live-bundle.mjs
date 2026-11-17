/**
 * Проверка, что прод отдаёт именно тот JS, который лежит в dist/.
 *
 * Сравниваем не только имя хэшированного файла, но и SHA-256 содержимого:
 * Cloudflare может закэшировать старый index.html, а имя ассета совпасть.
 *
 *   npm run check:live
 *   LIVE_URL=https://preview.example npm run check:live
 *
 * Код выхода 1 — прод отстал от сборки; 2 — нет dist или сеть не ответила.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const liveBase = (process.env.LIVE_URL || 'https://shop.noyume.ru').replace(/\/+$/, '');
const localIndex = path.join(root, 'dist', 'index.html');
const ASSET_RE = /<script[^>]+src="([^"]*\/assets\/index-[^"]+\.js)"/i;

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function fail(message, code = 1) {
  console.error(`\n✖ ${message}`);
  process.exit(code);
}

function assetFromHtml(html, label) {
  const match = html.match(ASSET_RE);
  if (!match) fail(`${label}: не нашёл <script src=".../assets/index-*.js">`, 2);
  return match[1];
}

function localAssetPath(asset) {
  const relative = asset.replace(/^\.?\//, '');
  return path.join(root, 'dist', relative);
}

async function fetchChecked(url, label, timeout) {
  let res;
  try {
    res = await fetch(url, {
      cache: 'no-store',
      headers: { 'cache-control': 'no-cache' },
      signal: AbortSignal.timeout(timeout),
    });
  } catch (e) {
    fail(`${label}: сеть не ответила (${e instanceof Error ? e.message : e})`, 2);
  }
  if (!res.ok) fail(`${label}: HTTP ${res.status}`, 2);
  return res;
}

if (!existsSync(localIndex)) {
  fail('нет dist/index.html — сначала выполни npm run build', 2);
}

const localHtml = await readFile(localIndex, 'utf8');
const localAsset = assetFromHtml(localHtml, 'dist');
const localFile = localAssetPath(localAsset);
if (!existsSync(localFile)) {
  fail(`dist/index.html ссылается на ${localAsset}, но файла нет — пересобери`, 2);
}
const localBytes = await readFile(localFile);
const localHash = sha256(localBytes);

const stamp = Date.now();
const liveHtmlRes = await fetchChecked(`${liveBase}/?bundle-check=${stamp}`, 'live index.html', 15000);
const liveHtml = await liveHtmlRes.text();
const liveAsset = assetFromHtml(liveHtml, 'live');
const liveAssetUrl = new URL(liveAsset, `${liveBase}/`);
liveAssetUrl.searchParams.set('bundle-check', String(stamp));
const liveAssetRes = await fetchChecked(liveAssetUrl, 'live bundle', 30000);
const liveBytes = Buffer.from(await liveAssetRes.arrayBuffer());
const liveHash = sha256(liveBytes);

console.log(`local: ${localAsset}  ${localHash}`);
console.log(`live:  ${liveAsset}  ${liveHash}`);

if (localAsset !== liveAsset || localHash !== liveHash) {
  fail(
    `прод отстал от dist: локально ${localAsset}, на ${liveBase} — ${liveAsset}. ` +
    'Выполни npm run deploy или проверь кэш Cloudflare.',
  );
}

console.log(`\n✓ ${liveBase} отдаёт текущую сборку.`);
