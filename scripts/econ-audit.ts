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
  FREE_CHAT_GIFT_Y,
  GIFT_CHAT_CAP_Y,
  dailyChatAllowanceY,
  PLANS,
  PLAN_ORDER,
  GEN_Y_PACKS,
  Y_RETAIL_RUB,
  RUB_PER_USD,
  MIN_MARGIN,
  FEES,
  COST_FACTOR,
  REVENUE_KEEP,
  breakEvenForCost,
  marginRatio,
  MUSIC_PRICE_FLOOR_RATE_RUB,
  packPriceFor,
  pricePerYFor,
  cheapestYRate,
  type PlanId,
} from '../src/constants/economy';
import { modelCost, type ModelCost } from '../src/constants/modelCosts';

/**
 * `modelCosts.ts` для чата уже хранит себестоимость худшего сценария
 * (10K входа + 1.2K выхода). Поэтому множитель не нужен: 1.0.
 */
const CHAT_CTX_FACTOR = 1.0;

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
let risks = 0;

console.log(`\nКурс ${RUB_PER_USD} ₽/$ · налог ${pct(FEES.tax)} · эквайринг ${pct(FEES.acquiring)} · FX ${pct(FEES.fx)} · сбои ${pct(FEES.failed)}`);
console.log(`От рубля выручки остаётся ${pct(REVENUE_KEEP)}, затраты провайдера ×${COST_FACTOR.toFixed(3)}`);
console.log(`Floor-курс цен: ${perYRate.toFixed(2)} ₽ за Y (исторический 300 Y на Pro −15%) — все floor-цены считаются от него`);

/* ───────────────────────── 1. Цена каждой модели ───────────────────────── */

console.log('\n=== 1. Модели: цена против себестоимости (чистыми, после налогов) ===\n');
console.log('модель                          цена   себест.    марж.  мин.цена  вердикт');
console.log('─'.repeat(86));

const priced: Array<{ row: Row; cost: ModelCost; perY: number }> = [];

for (const row of rows) {
  if (!row.active) continue;
  const cost = modelCost(row.provider, row.api_id);
  if (!cost) continue;
  if (row.price_unit === 'video-quote' || row.price_unit === 'audio-quote') continue;
  if (row.price_y <= 0) continue;

  const usd = cost.unit === 'message' ? cost.usd * CHAT_CTX_FACTOR : cost.usd;
  const floorRate = row.kind === 'music' ? MUSIC_PRICE_FLOOR_RATE_RUB : undefined;
  const margin = marginRatio(row.price_y, usd, floorRate) ?? 0;
  const floor = breakEvenForCost(usd, floorRate);
  // Цена ниже безубыточной — это убыток даже при «нормальной» марже от
  // розничного Y: на большом паке Pro Y продаётся дешевле, чем заложено.
  const bad = margin < 1 + MIN_MARGIN || row.price_y < floor;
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

/* ─────────────── 2. Тарифы: реальная выдача и стресс-тест ─────────────── */

/** Y за месяц: дневная доля недельного пакета × 30 дней. */
const DAYS_PER_MONTH = 30;

/**
 * Бесплатный бонус — 1 Y чата в день для всех; подписка добавляет
 * автоматическую квоту: Yume +2 (всего 3), Pro +6 (всего 7). `wallet_claim`
 * выдаёт только бесплатный 1 Y, квота начисляется в
 * `wallet_accrue_subscription_chat`.
 *
 * `weeklyY`/`weeklyChatY` в PLANS остались для старого бандла и
 * SQL-совместимости, но живой выдачи по ним нет. Поэтому в основном расчёте
 * Y/мес = 0, а не 60/90.
 */
const WEEKLY_Y_GRANTED = false;
const chatQuotaMonthly = (plan: PlanId) =>
  dailyChatAllowanceY(plan) * DAYS_PER_MONTH;

/** Y за месяц, если недельный пакет включат обратно (стресс-тест). */
const potentialRewardMonthly = (plan: PlanId) =>
  (PLANS[plan].weeklyY / 7) * DAYS_PER_MONTH;

const rank: Record<string, number> = { free: 0, yume: 1, yumePro: 2 };
const chatModels = rows.filter((r) => r.kind === 'chat' && r.active);
const chatCostUsd = (r: Row) => (modelCost(r.provider, r.api_id)?.usd ?? 0) * CHAT_CTX_FACTOR;
const chatRub = (r: Row) => rubCost(chatCostUsd(r));

/**
 * В текущем чате реплика списывает фактические копейки из `chat_balance`,
 * а не `price_y` модели. `price_y` остаётся нижней границей для старого
 * бандла; для аудита тарифа важна только себестоимость реплики.
 */
const chatSorted = [...chatModels].sort((a, b) => chatRub(a) - chatRub(b));
const stdChat = chatSorted[0];
const premiumChat = chatSorted[chatSorted.length - 1];

const maxPerYFor = (plan: PlanId) => {
  const p = PLANS[plan];
  const allowed = priced.filter(
    (m) => (rank[m.row.tier ?? 'free'] ?? 0) <= p.tierRank,
  );
  return Math.max(...allowed.map((m) => m.perY), 0);
};

console.log('\n=== 2. Тарифы: цена против реальной выдачи ===\n');
console.log(`Чат: обычный ${stdChat.api_id} — ${RUB(chatRub(stdChat))}/сообщение, флагман ${premiumChat.api_id} — ${RUB(chatRub(premiumChat))}/сообщение`);
console.log('Дневного бюджета нет: 1 Y = 100 копеек покрытия. Бесплатный бонус — 1 Y/день всем; квота подписки: Yume +2, Pro +6 Y/день.');
console.log('Итого в день: Free 1, Yume 3, Pro 7 Y; за месяц — до 30/90/210 Y, если забирать и тратить каждый день.');
console.log(`Бесплатный подарок копится до ${GIFT_CHAT_CAP_Y.free}/${GIFT_CHAT_CAP_Y.yume}/${GIFT_CHAT_CAP_Y.pro} Y (Free/Yume/Pro); остаток сгорает в начале месяца. Квота подписки и купленный Y не сгорают.\n`);
console.log('тариф  цена  Y/мес  Y(макс)  квота(макс)  всего(макс)  типичный  вердикт');
console.log('─'.repeat(96));

for (const plan of PLAN_ORDER) {
  const p = PLANS[plan];
  const y = WEEKLY_Y_GRANTED ? potentialRewardMonthly(plan) : 0;
  const maxPerY = maxPerYFor(plan);
  const yMax = y * maxPerY;
  // 1 Y чата = 100 копеек покрытия, поэтому N Y подарка = N ₽ затрат.
  const giftMax = chatQuotaMonthly(plan);
  const totalMax = yMax + giftMax;
  const totalTyp = y * maxPerY * 0.5 + giftMax * 0.5;
  const revenue = net(p.prices.month);
  const bad = p.prices.month > 0 && totalMax > revenue;
  if (bad) failures += 1;

  console.log(
    [
      plan.padEnd(6),
      `${p.prices.month} ₽`.padStart(7),
      String(y).padStart(6),
      RUB(yMax).padStart(8),
      RUB(giftMax).padStart(14),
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

console.log('\nСтресс-тест, если вернуть weeklyY (сейчас не начисляется):');
for (const plan of ['yume', 'pro'] as PlanId[]) {
  const p = PLANS[plan];
  const y = potentialRewardMonthly(plan);
  const yMax = y * maxPerYFor(plan);
  const totalMax = yMax + chatQuotaMonthly(plan);
  const revenue = net(p.prices.month);
  const delta = revenue - totalMax;
  if (delta < 0) risks += 1;
  console.log(
    `  ${plan.padEnd(5)} — ${y} Y/мес (${RUB(yMax)}) + квота ${RUB(chatQuotaMonthly(plan))} = ${RUB(totalMax)}; ` +
      `выручка ${RUB(revenue)} → ${delta >= 0 ? `+${RUB(delta)}` : `⚠ минус ${RUB(-delta)}`}`,
  );
}
console.log('  Это не текущий убыток, а запас прочности на случай возврата пакета.');

console.log('\nСколько чистой выручки уходит на Y чата при полной выжимке квоты:');
for (const plan of PLAN_ORDER) {
  const p = PLANS[plan];
  if (p.prices.month === 0) {
    console.log(
      `  ${plan.padEnd(5)} — бесплатный: ${FREE_CHAT_GIFT_Y} Y/день = ${RUB(chatQuotaMonthly(plan))}/мес маркетинговых расходов`,
    );
    continue;
  }
  const revenue = net(p.prices.month);
  const quota = chatQuotaMonthly(plan);
  console.log(
    `  ${plan.padEnd(5)} — ${quota} Y/мес = ${RUB(quota)} · ${pct(quota / revenue)} чистой выручки; остаётся ${RUB(revenue - quota)}`,
  );
}

/* ─────────────────────────── 3. Паки Y ─────────────────────────── */

console.log('\n=== 3. Паки генерации: выручка против худшей траты ===\n');
console.log('пак          цена   ₽/Y   себест.(макс)  чистыми  маржа  вердикт');
console.log('─'.repeat(78));

const maxPerY = Math.max(...priced.map((m) => m.perY), 0);
for (const pack of GEN_Y_PACKS) {
  for (const plan of ['free', 'yume', 'pro'] as PlanId[]) {
    const price = packPriceFor(pack, plan);
    const costMax = pack.y * maxPerY;
    const margin = net(price) / costMax;
    const bad = margin < 1;
    if (bad) failures += 1;
    console.log(
      [
        `${pack.y} Y ${plan}`.padEnd(16),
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

/* ────────────── 4. Чат: сколько Y чата покрывает реплику ────────────── */

console.log('\n=== 4. Чат: сколько Y чата покрывает реплику ===\n');
console.log('модель                                   себест.  Y чата/репл.');
console.log('─'.repeat(78));
for (const r of chatModels) {
  const rub = rubCost(chatCostUsd(r));
  // 1 Y чата = 100 копеек покрытия, поэтому Y на реплику = себестоимость в ₽.
  console.log(
    [
      `${r.provider}:${r.api_id}`.padEnd(40),
      RUB(rub).padStart(9),
      `${rub.toFixed(2)} Y`.padStart(14),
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
  message: 'из запаса Y чата, по себестоимости',
};
for (const { row } of priced) {
  console.log(
    [
      `${row.provider}:${row.api_id}`.padEnd(31),
      row.price_unit.padEnd(15),
      (row.kind === 'chat' ? '—' : `${(row.price_y * Y_RETAIL_RUB).toFixed(0)} ₽`).padStart(11),
      `  ${MARKET[row.price_unit] ?? '—'}`,
    ].join(' '),
  );
}

console.log(
  `\nПроблем: ${failures}` +
    (risks ? ` · рисков при возврате weeklyY: ${risks}` : ''),
);
process.exit(failures > 0 ? 1 : 0);
