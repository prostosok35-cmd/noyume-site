/**
 * Сверка каталога ai_models с живыми каталогами провайдеров.
 *
 *   npm run models:sync
 *
 * Ничего не меняет в базе: читает публичный /v1/models Ofox, публичные
 * каталоги Problembo и таблицу ai_models, затем пишет отчёт в docs/.
 * Цены провайдера пересчитываются в Y по той же формуле, что в
 * supabase/functions/_shared/economy.ts (худший сценарий: 10K входа +
 * 1.2K выхода, минимальная маржа 15%, самый дешёвый курс Y).
 *
 * Секреты не нужны: у Ofox каталог публичный, у Problembo каталоги тоже.
 * Нужны только VITE_SUPABASE_URL и publishable key, чтобы прочитать
 * текущий каталог (RLS разрешает select).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const SUPABASE_URL = (process.env.VITE_SUPABASE_URL ?? '').replace(/\/+$/, '');
const SUPABASE_KEY =
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? process.env.VITE_SUPABASE_ANON_KEY ?? '';

const OFOX_MODELS_URL = 'https://api.ofox.ai/v1/models';
const PROBLEMBO_CATALOGS = [
  ['image', 'https://problembo.com/api/v1/image-gen/catalog?locale=ru'],
  ['image-edit', 'https://problembo.com/api/v1/ai-photo-editor/catalog?locale=ru'],
  ['video', 'https://problembo.com/api/v1/video-gen/catalog?locale=ru'],
];

/** Экономика Y — те же константы, что в _shared/economy.ts. */
const ECON = {
  rubPerUsd: 90,
  tax: 0.06,
  acquiring: 0.035,
  fx: 0.06,
  failed: 0.03,
  minMargin: 0.15,
  /** 300 Y на Pro: 840 ₽ −15% = 714 ₽ → 2.38 ₽ за Y. */
  cheapestYRate: 2.38,
};
const REVENUE_KEEP = 1 - ECON.tax - ECON.acquiring;
const COST_FACTOR = (1 + ECON.fx) * (1 + ECON.failed);

function priceForCost(costUsd) {
  if (!Number.isFinite(costUsd) || costUsd <= 0) return null;
  const costRub = costUsd * ECON.rubPerUsd * COST_FACTOR;
  const perY = ECON.cheapestYRate * REVENUE_KEEP;
  return Math.max(1, Math.ceil((costRub * (1 + ECON.minMargin)) / perY));
}

/** Себестоимость одного сообщения чата: 10K входа + 1.2K выхода. */
function chatCostUsd(inputUsdPer1m, outputUsdPer1m) {
  if (!Number.isFinite(inputUsdPer1m) || !Number.isFinite(outputUsdPer1m)) return null;
  return (inputUsdPer1m / 1_000_000) * 10_000 + (outputUsdPer1m / 1_000_000) * 1_200;
}

function fmtUsd(n) {
  if (!Number.isFinite(n)) return '—';
  if (n === 0) return '$0';
  return `$${n < 0.01 ? n.toFixed(4) : n.toFixed(2)}`;
}

function fmtDate(created) {
  if (!created) return '—';
  return new Date(created * 1000).toISOString().slice(0, 10);
}

function ofoxKind(m) {
  const out = m.architecture?.output_modalities ?? [];
  if (out.includes('video')) return 'video';
  if (out.includes('image')) return 'image';
  if (out.includes('audio')) return 'tts';
  return 'chat';
}

function ratesOf(m) {
  const prompt = Number(m.pricing?.prompt);
  const completion = Number(m.pricing?.completion);
  const image = Number(m.pricing?.output_image);
  const video = Number(m.pricing?.output_video_per_second);
  return {
    inputUsdPer1m: Number.isFinite(prompt) ? prompt * 1_000_000 : null,
    outputUsdPer1m: Number.isFinite(completion) ? completion * 1_000_000 : null,
    imageUsd: Number.isFinite(image) && image > 0 ? image : null,
    videoUsdPerSec: Number.isFinite(video) && video > 0 ? video : null,
  };
}

async function getJson(url, label) {
  let last;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      if (!res.ok) throw new Error(`${label}: HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      last = e;
      if (attempt === 0) await new Promise((r) => setTimeout(r, 800));
    }
  }
  throw new Error(`${label}: сеть не ответила (${last instanceof Error ? last.message : last})`);
}

async function loadOfox() {
  const body = await getJson(OFOX_MODELS_URL, 'Ofox /models');
  const data = Array.isArray(body?.data) ? body.data : [];
  return data
    .filter((m) => typeof m?.id === 'string' && m.id)
    .map((m) => {
      const kind = ofoxKind(m);
      const rates = ratesOf(m);
      const cost = kind === 'chat'
        ? chatCostUsd(rates.inputUsdPer1m, rates.outputUsdPer1m)
        : kind === 'image' && rates.imageUsd
          ? rates.imageUsd
          : null;
      return {
        provider: 'ofox',
        api_id: m.id,
        name: typeof m.name === 'string' && m.name ? m.name : m.id,
        kind,
        created: Number(m.created) || null,
        ...rates,
        costUsd: cost,
        suggestedY: priceForCost(cost),
      };
    });
}

async function loadProblembo() {
  const out = [];
  for (const [kind, url] of PROBLEMBO_CATALOGS) {
    const body = await getJson(url, `Problembo ${kind}`);
    const list = Array.isArray(body?.models) ? body.models : [];
    for (const m of list) {
      if (typeof m?.id !== 'string' || !m.id || m.disabled) continue;
      out.push({
        provider: 'problembo',
        api_id: m.id,
        name: typeof m.name === 'string' && m.name ? m.name : m.id,
        kind,
        created: null,
        inputUsdPer1m: null,
        outputUsdPer1m: null,
        imageUsd: null,
        videoUsdPerSec: null,
        costUsd: null,
        suggestedY: null,
        plus18: Boolean(m.plus18),
      });
    }
  }
  // Один и тот же id может встретиться в двух каталогах — оставляем первый.
  const seen = new Set();
  return out.filter((m) => {
    const key = `${m.provider}:${m.api_id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function loadDb() {
  if (!SUPABASE_URL || !SUPABASE_KEY) return { rows: [], error: 'нет VITE_SUPABASE_URL/ключа' };
  const url = `${SUPABASE_URL}/rest/v1/ai_models?select=api_id,provider,kind,display_label,active,price_y,sort_order&order=sort_order`;
  let last = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` },
        signal: AbortSignal.timeout(30_000),
      });
      if (!res.ok) return { rows: [], error: `Supabase HTTP ${res.status}` };
      const rows = await res.json();
      return { rows: Array.isArray(rows) ? rows : [], error: null };
    } catch (e) {
      last = e;
      if (attempt === 0) await new Promise((r) => setTimeout(r, 800));
    }
  }
  return { rows: [], error: last instanceof Error ? last.message : 'Supabase недоступен' };
}

function mdTable(headers, rows) {
  if (rows.length === 0) return '_нет_\n';
  const head = `| ${headers.join(' | ')} |\n| ${headers.map(() => '---').join(' | ')} |\n`;
  return head + rows.map((r) => `| ${r.join(' | ')} |`).join('\n') + '\n';
}

const ofox = await loadOfox();
const problembo = await loadProblembo();
const providers = [...ofox, ...problembo];
const { rows: db, error: dbError } = await loadDb();
const dbKey = new Set(db.map((r) => `${r.provider}:${r.api_id}`));
const dbByKey = new Map(db.map((r) => [`${r.provider}:${r.api_id}`, r]));
const providerKey = new Set(providers.map((m) => `${m.provider}:${m.api_id}`));

const missing = providers.filter((m) => !dbKey.has(`${m.provider}:${m.api_id}`));
const missingRecent = [...missing].sort((a, b) => (b.created ?? 0) - (a.created ?? 0));
const missingChat = missing.filter((m) => m.kind === 'chat');
const missingOfoxChat = missingChat.filter((m) => m.provider === 'ofox');

const stale = db.filter(
  (r) => r.active && r.provider === 'ofox' && !providerKey.has(`ofox:${r.api_id}`),
);

/** Цена в каталоге ниже безубыточной при текущем прайсе провайдера. */
const underpriced = [];
for (const row of db) {
  if (!row.active || row.provider !== 'ofox' || row.kind !== 'chat') continue;
  const live = ofox.find((m) => m.api_id === row.api_id);
  if (!live || !live.suggestedY) continue;
  if (Number(row.price_y) < live.suggestedY) {
    underpriced.push({
      ...live,
      dbPriceY: Number(row.price_y),
      delta: live.suggestedY - Number(row.price_y),
    });
  }
}

const countsBy = (list, key) =>
  list.reduce((acc, item) => {
    const k = key(item);
    acc[k] = (acc[k] ?? 0) + 1;
    return acc;
  }, {});

const ofoxKinds = countsBy(ofox, (m) => m.kind);
const pbKinds = countsBy(problembo, (m) => m.kind);
const missingKinds = countsBy(missing, (m) => m.kind);

const reportDate = new Date().toISOString().slice(0, 10);
const lines = [];
lines.push(`# Синхронизация каталога моделей — ${reportDate}`);
lines.push('');
lines.push('Проверка только читает каталоги и `ai_models`; прод не меняется.');
lines.push('');
lines.push('## Сводка');
lines.push('');
lines.push(mdTable(
  ['Источник', 'Всего', 'Нет в ai_models'],
  [
    ['Ofox', String(ofox.length), String(missing.filter((m) => m.provider === 'ofox').length)],
    ['Problembo', String(problembo.length), String(missing.filter((m) => m.provider === 'problembo').length)],
    ['ai_models (активных)', String(db.filter((r) => r.active).length), '—'],
  ],
));
lines.push('');
lines.push(`- Ofox по видам: ${Object.entries(ofoxKinds).map(([k, v]) => `${k} ${v}`).join(', ')}.`);
lines.push(`- Problembo по видам: ${Object.entries(pbKinds).map(([k, v]) => `${k} ${v}`).join(', ')}.`);
lines.push(`- Пропущено по видам: ${Object.entries(missingKinds).map(([k, v]) => `${k} ${v}`).join(', ')}.`);
lines.push(`- Пропало у Ofox, но активно у нас: ${stale.length}.`);
lines.push(`- Цена ниже безубыточной: ${underpriced.length}.`);
if (dbError) lines.push(`- ⚠️ Каталог из базы не прочитан: ${dbError}.`);
lines.push('');

lines.push('## Новые модели Ofox (свежие сверху)');
lines.push('');
lines.push('Цена Y — предложение по формуле: 10K входа + 1.2K выхода, маржа 15%.');
lines.push('');
lines.push(mdTable(
  ['Релиз', 'api_id', 'Вид', 'Вход $/1M', 'Выход $/1M', 'Себестоимость', 'Y'],
  missingOfoxChat
    .sort((a, b) => (b.created ?? 0) - (a.created ?? 0))
    .slice(0, 40)
    .map((m) => [
      fmtDate(m.created),
      `\`${m.api_id}\``,
      m.kind,
      fmtUsd(m.inputUsdPer1m),
      fmtUsd(m.outputUsdPer1m),
      fmtUsd(m.costUsd),
      m.suggestedY ? String(m.suggestedY) : '—',
    ]),
));
lines.push('');

lines.push('## Пропали у Ofox (в каталоге активны)');
lines.push('');
lines.push(mdTable(
  ['api_id', 'Название', 'Вид', 'Цена Y'],
  stale.map((r) => [`\`${r.api_id}\``, r.display_label ?? '—', r.kind, String(r.price_y)]),
));
lines.push('');

lines.push('## Цена ниже безубыточной');
lines.push('');
lines.push(mdTable(
  ['api_id', 'Сейчас Y', 'Нужно Y', 'Разница', 'Вход $/1M', 'Выход $/1M'],
  underpriced.map((m) => [
    `\`${m.api_id}\``,
    String(m.dbPriceY),
    String(m.suggestedY),
    `+${m.delta}`,
    fmtUsd(m.inputUsdPer1m),
    fmtUsd(m.outputUsdPer1m),
  ]),
));
lines.push('');

lines.push('## Все отсутствующие (по видам)');
lines.push('');
for (const kind of ['chat', 'image', 'image-edit', 'video', 'tts']) {
  const list = missing.filter((m) => m.kind === kind);
  if (list.length === 0) continue;
  lines.push(`### ${kind} — ${list.length}`);
  lines.push('');
  lines.push(list.map((m) => `- \`${m.api_id}\` (${m.provider})${m.created ? ` · ${fmtDate(m.created)}` : ''}`).join('\n'));
  lines.push('');
}

const reportDir = path.join(process.cwd(), 'docs');
mkdirSync(reportDir, { recursive: true });
const reportPath = path.join(reportDir, `models-sync-${reportDate}.md`);
writeFileSync(reportPath, lines.join('\n'), 'utf8');

console.log(`Ofox: ${ofox.length} моделей, Problembo: ${problembo.length}.`);
console.log(`Нет в ai_models: ${missing.length} (chat ${missingChat.length}, image ${missingKinds.image ?? 0}, video ${missingKinds.video ?? 0}).`);
console.log(`Пропало у Ofox: ${stale.length}; цена ниже безубыточной: ${underpriced.length}.`);
console.log('\nСвежие отсутствующие чат-модели:');
for (const m of missingOfoxChat.sort((a, b) => (b.created ?? 0) - (a.created ?? 0)).slice(0, 12)) {
  console.log(
    `  ${fmtDate(m.created)}  ${m.api_id.padEnd(42)} ${fmtUsd(m.inputUsdPer1m)}/${fmtUsd(m.outputUsdPer1m)}  → ${m.suggestedY ?? '—'} Y`,
  );
}
if (underpriced.length > 0) {
  console.log('\n⚠️ Цена ниже безубыточной:');
  for (const m of underpriced) {
    console.log(`  ${m.api_id}: ${m.dbPriceY} Y → нужно ${m.suggestedY} Y`);
  }
}
console.log(`\nОтчёт: ${path.relative(process.cwd(), reportPath)}`);
