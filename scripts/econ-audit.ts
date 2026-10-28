/**
 * Аудит экономики: сверяет цены из `ai_models` с себестоимостью из
 * `modelCosts.ts` и считает маржу в рублях с учётом реальных накладных:
 * налог, эквайринг, курс/комиссия за перевод провайдеру, повторные генерации.
 *
 * Запуск (нужен .env с VITE_SUPABASE_URL и VITE_SUPABASE_PUBLISHABLE_KEY):
 *   npx esbuild scripts/econ-audit.ts --bundle --platform=node --format=esm \
 *     --outfile=.tmp-audit.mjs && node --env-file=.env .tmp-audit.mjs
 *
 * Скрипт ничего не меняет. Код возврата 1 — если хоть одна позиция убыточна
 * или падает ниже минимальной маржи; это удобно вешать в CI.
 */
import {
  PLANS,
  PLAN_ORDER,
  Y_PACKS,
  Y_RETAIL_RUB,
  RUB_PER_USD,
  MIN_MARGIN,
  FEES,
  COST_FACTOR,
  REVENUE_KEEP,
  breakEvenForCost,
  marginRatio,
  packPriceFor,
  pricePerYFor,
  cheapestYRate,
  type PlanId,
} from '../src/constants/economy';
import { modelCost, type ModelCost } from '../src/constants/modelCosts';

/**
 * Сервер режет историю чата до 24 реплик / 12 000 символов, а в прайсе
 * себестоимость сообщения — «1K входа + 500 выхода». Отсюда множитель на
 * реальный запрос: ~3K входа + 600 выхода.
 */
const CHAT_CTX_FACTOR = 1.9;

interface Row {
  provider: string;
  api_id: string;
  price_y: number;
  price_unit: string;
  tier: string | null;
  kind: string;
  active: boolean;
}

const url = process.env.VITE_SUPABASE_URL;
const key =
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? process.env.VITE_SUPABASE_ANON_KEY;
if (!url || !key) {
  console.error(
    'Нужны VITE_SUPABASE_URL и VITE_SUPABASE_PUBLISHABLE_KEY (см. .env)',
  );
  process.exit(2);
}

/** Supabase из песочницы иногда отвечает по IPv6 в таймаут — три попытки. */
async function fetchRows(): Promise<Row[]> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const res = await fetch(
        `${url}/rest/v1/ai_models?select=provider,api_id,price_y,price_unit,tier,kind,active`,
        { headers: { apikey: key, Authorization: `Bearer ${key}` } },
      );
      if (!res.ok) {
        console.error(`ai_models: HTTP ${res.status} ${await res.text()}`);
        process.exit(2);
      }
      return (await res.json()) as Row[];
    } catch (e) {
      lastError = e;
      await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
  console.error(`Не удалось прочитать ai_models: ${String(lastError)}`);
  process.exit(2);
}

const rows = await fetchRows();

const RUB = (n: number) => `${n.toFixed(2)} ₽`;
/** Себестоимость в рублях с FX и долей сбоев. */
const rubCost = (usd: number) => usd * RUB_PER_USD * COST_FACTOR;
/** Сколько остаётся от рубля выручки после налога и эквайринга. */
const net = (rub: number) => rub * REVENUE_KEEP;
const pct = (n: number) => `${(n * 100).toFixed(0)}%`;
const perYRate = cheapestYRate();

let failures = 0;

console.log(`\nКурс ${RUB_PER_USD} ₽/$ · налог ${pct(FEES.tax)} · эквайринг ${pct(FEES.acquiring)} · FX ${pct(FEES.fx)} · сбои ${pct(FEES.failed)}`);
console.log(`От рубля выручки остаётся ${pct(REVENUE_KEEP)}, затраты провайдера ×${COST_FACTOR.toFixed(3)}`);
console.log(`Самый дешёвый проданный Y: ${perYRate.toFixed(2)} ₽ (300 Y на Pro) — все цены считаются от него`);

/* ───────────────────────── 1. Цена каждой модели ───────────────────────── */

console.log('\n=== 1. Модели: цена против себестоимости (чистыми, после налогов) ===\n');
console.log('модель                          цена   себест.    марж.  мин.цена  вердикт');
console.log('─'.repeat(86));

const priced: Array<{ row: Row; cost: ModelCost; perY: number }> = [];

for (const row of rows) {
  const cost = modelCost(row.provider, row.api_id);
  if (!cost) continue;
  if (row.price_unit === 'video-quote' || row.price_unit === 'audio-quote') continue;
  if (row.price_y <= 0) continue;

  const usd = cost.unit === 'message' ? cost.usd * CHAT_CTX_FACTOR : cost.usd;
  const margin = marginRatio(row.price_y, usd) ?? 0;
  const floor = breakEvenForCost(usd);
  const bad = margin < 1 + MIN_MARGIN;
  if (bad) failures += 1;
  priced.push({ row, cost, perY: rubCost(usd) / row.price_y });

  console.log(
    [
      `${row.provider}:${row.api_id}`.padEnd(31),
      `${row.price_y} Y`.padStart(7),
      RUB(rubCost(usd)).padStart(9),
      `×${margin.toFixed(2)}`.padStart(7),
      `${floor} Y`.padStart(9),
      bad ? '⚠ НИЖЕ МИНИМУМА' : row.price_y > floor ? 'запас есть' : 'на минимуме',
    ].join(' '),
  );
}

/* ─────────────── 2. Сколько стоит выжать тариф (худший сценарий) ─────────────── */

/** Y за месяц: недельный пакет × 4,35 недели. */
const WEEKS_PER_MONTH = 4.35;
const rewardMonthly = (plan: PlanId) => PLANS[plan].weeklyY * WEEKS_PER_MONTH;

const rank: Record<string, number> = { free: 0, yume: 1, yumePro: 2 };
const chatModels = rows.filter((r) => r.kind === 'chat' && r.active);
const chatCostUsd = (r: Row) => (modelCost(r.provider, r.api_id)?.usd ?? 0) * CHAT_CTX_FACTOR;
const chatRub = (r: Row) => rubCost(chatCostUsd(r));

/**
 * Квота — это число сообщений, а себестоимость сообщения зависит от модели:
 * обычная RP-модель ≈ 9 копеек, aion-3.5-mini (флагман Venice) ≈ 26 копеек.
 * Поэтому тариф считаем дважды: по обычному чату (обещание) и по флагману
 * (риск, если квота не различает модели).
 */
const chatSorted = [...chatModels].sort((a, b) => chatRub(a) - chatRub(b));
const stdChat = chatSorted[0];
const premiumChat = chatSorted[chatSorted.length - 1];

console.log('\n=== 2. Тарифы: цена против полной выжимки ===\n');
console.log(`Чат: обычный ${stdChat.api_id} — ${RUB(chatRub(stdChat))}/сообщение, флагман ${premiumChat.api_id} — ${RUB(chatRub(premiumChat))}/сообщение`);
console.log('(история на сервере уже порезана до 24 реплик / 12k символов — это учтено)\n');
console.log('тариф  цена  Y/мес  Y(макс)  чат/мес(макс)  флагман/мес  всего(макс)  типичный  вердикт');
console.log('─'.repeat(104));

for (const plan of PLAN_ORDER) {
  const p = PLANS[plan];
  const y = rewardMonthly(plan);
  const allowed = priced.filter((m) => (rank[m.row.tier ?? 'free'] ?? 0) <= p.tierRank);
  const maxPerY = Math.max(...allowed.map((m) => m.perY), 0);
  const avgPerY = allowed.reduce((s, m) => s + m.perY, 0) / Math.max(1, allowed.length);

  const yMax = y * maxPerY;
  // Флагман занимает price_y единиц квоты, поэтому сообщений за неделю меньше.
  const chatMax =
    ((p.weeklyMessages * WEEKS_PER_MONTH) / Math.max(1, stdChat.price_y)) * chatRub(stdChat);
  const premiumMax =
    ((p.weeklyMessages * WEEKS_PER_MONTH) / Math.max(1, premiumChat.price_y)) *
    chatRub(premiumChat);
  const totalMax = yMax + chatMax;
  // Типичный активный: половина Y потрачена, 10% квоты чата.
  const totalTyp =
    y * avgPerY * 0.5 + p.weeklyMessages * WEEKS_PER_MONTH * chatRub(stdChat) * 0.1;
  const revenue = net(p.prices.month);
  const bad = p.prices.month > 0 && totalMax > revenue;
  if (bad) failures += 1;

  console.log(
    [
      plan.padEnd(6),
      `${p.prices.month} ₽`.padStart(7),
      String(y).padStart(6),
      RUB(yMax).padStart(8),
      RUB(chatMax).padStart(13),
      RUB(premiumMax).padStart(12),
      RUB(totalMax).padStart(12),
      RUB(totalTyp).padStart(9),
      p.prices.month === 0
        ? 'маркетинг'
        : bad
          ? `⚠ убыток ${RUB(totalMax - revenue)}`
          : `+${RUB(revenue - totalMax)}`,
    ].join(' '),
  );
}

console.log('\nКакую квоту тариф выдерживает (себестоимость ≤ 40% выручки, обычный чат):');
for (const plan of PLAN_ORDER) {
  const p = PLANS[plan];
  if (p.prices.month === 0) {
    console.log(`  ${plan.padEnd(5)} — бесплатный, квота ${p.weeklyMessages}/нед = ${RUB(p.weeklyMessages * WEEKS_PER_MONTH * chatRub(stdChat))}/мес маркетинговых расходов`);
    continue;
  }
  const budget = net(p.prices.month) * 0.4;
  const units = Math.floor(budget / (WEEKS_PER_MONTH * chatRub(stdChat)));
  const msgs = Math.floor(units / Math.max(1, stdChat.price_y));
  console.log(
    `  ${plan.padEnd(5)} — бюджет ${RUB(budget)}, это ${msgs} сообщений/нед (сейчас ${p.weeklyMessages}: ${msgs < p.weeklyMessages ? `на ${(p.weeklyMessages / Math.max(1, msgs)).toFixed(1)}× больше ориентира, но в плюсе` : 'в норме'})`,
  );
}

/* ─────────────────────────── 3. Паки Y ─────────────────────────── */

console.log('\n=== 3. Паки: выручка против худшей траты (все Y на самую дорогую модель) ===\n');
console.log('пак     цена   ₽/Y   себест.(макс)  чистыми  маржа  вердикт');
console.log('─'.repeat(78));

const maxPerY = Math.max(...priced.map((m) => m.perY), 0);
for (const pack of Y_PACKS) {
  for (const plan of ['free', 'yume', 'pro'] as PlanId[]) {
    const price = packPriceFor(pack, plan);
    const costMax = pack.y * maxPerY;
    const margin = net(price) / costMax;
    const bad = margin < 1 + MIN_MARGIN;
    if (bad) failures += 1;
    console.log(
      [
        `${pack.y} Y ${plan}`.padEnd(13),
        `${price} ₽`.padStart(6),
        pricePerYFor(pack, plan).toFixed(2).padStart(6),
        RUB(costMax).padStart(14),
        RUB(net(price)).padStart(8),
        `×${margin.toFixed(2)}`.padStart(6),
        bad ? '⚠ НИЖЕ МИНИМУМА' : 'ок',
      ].join(' '),
    );
  }
}

/* ────────────── 4. Чат сверх квоты: сколько платит пользователь ────────────── */

console.log('\n=== 4. Чат сверх квоты: цена для пользователя против себестоимости ===\n');
console.log('модель                                   цена   себест.   наценка');
console.log('─'.repeat(74));
for (const r of chatModels) {
  const y = r.price_y;
  console.log(
    [
      `${r.provider}:${r.api_id}`.padEnd(40),
      `${y} Y`.padStart(6),
      RUB(rubCost(chatCostUsd(r))).padStart(9),
      `×${((y * Y_RETAIL_RUB) / rubCost(chatCostUsd(r))).toFixed(0)}`.padStart(8),
    ].join(' '),
  );
}

/* ────────────────────────── 5. Итоги ────────────────────────── */

console.log('\n=== 5. Цена действия для пользователя против рынка ===\n');
console.log('модель                          действие        цена акции   рынок');
console.log('─'.repeat(86));
const MARKET: Record<string, string> = {
  image: '4–10 ₽ за картинку (боты)',
  edit: '8–15 ₽ (правка у ботов)',
  'voice-200-chars': '3–6 ₽ (озвучка)',
  'music-gen': '15–30 ₽ за трек',
  message: '0 ₽ в пределах квоты',
};
for (const { row } of priced) {
  console.log(
    [
      `${row.provider}:${row.api_id}`.padEnd(31),
      row.price_unit.padEnd(15),
      `${(row.price_y * Y_RETAIL_RUB).toFixed(0)} ₽`.padStart(11),
      `  ${MARKET[row.price_unit] ?? '—'}`,
    ].join(' '),
  );
}

console.log(`\nПроблем: ${failures}`);
process.exit(failures > 0 ? 1 : 0);
