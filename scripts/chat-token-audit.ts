/**
 * Аудит текстовых моделей по фактическим токенам.
 *
 * Считает себестоимость одного сообщения по ставкам провайдера за 1M токенов,
 * сравнивает каталожную цену `price_y` с себестоимостью и показывает, сколько
 * реплик покрывает бесплатный бонус 1 Y чата в день плюс автоматическая квота
 * подписки (Yume +2, Pro +6; всего 3/7 Y/день). Дневного бюджета нет: число
 * реплик зависит от модели и длины контекста. Бесплатный подарок копится до
 * 7/15/25 Y и сгорает в начале месяца; квота подписки и купленный Y не сгорают.
 *
 * Запуск:
 *   npx esbuild scripts/chat-token-audit.ts --bundle --platform=node --format=esm \
 *     --outfile=.tmp-chat-audit.mjs && node --env-file=.env .tmp-chat-audit.mjs
 *
 * Скрипт ничего не меняет. Код возврата 1 — есть модель ниже минимальной
 * маржи; 2 — нет данных/каталога.
 */
import { modelCost } from '../src/constants/modelCosts';
import {
  COST_FACTOR,
  dailyChatAllowanceY,
  GIFT_CHAT_CAP_Y,
  FEES,
  MIN_MARGIN,
  REVENUE_KEEP,
  RUB_PER_USD,
  breakEvenForCost,
  cheapestYRate,
} from '../src/constants/economy';

interface Row {
  provider: string;
  api_id: string;
  price_y: number;
  price_unit: string;
  active: boolean;
}

interface Scenario {
  id: string;
  label: string;
  input: number;
  output: number;
}

/**
 * Сервер режет историю до 24 000 символов и ставит max_tokens 1200.
 * Для русского текста 24k символов — примерно 8–10k токенов; сверху идёт
 * системный промпт и карточка персонажа, поэтому максимум считаем 10k.
 */
const SCENARIOS: Scenario[] = [
  { id: 'short', label: 'короткий', input: 1000, output: 250 },
  { id: 'typical', label: 'типичный', input: 4000, output: 600 },
  { id: 'max', label: 'максимум', input: 10000, output: 1200 },
];

const url = process.env.VITE_SUPABASE_URL;
const key =
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? process.env.VITE_SUPABASE_ANON_KEY;
if (!url || !key) {
  console.error('Нужны VITE_SUPABASE_URL и VITE_SUPABASE_PUBLISHABLE_KEY (см. .env)');
  process.exit(2);
}

async function fetchChatRows(): Promise<Row[]> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const res = await fetch(
        `${url}/rest/v1/ai_models?select=provider,api_id,price_y,price_unit,active&kind=eq.chat&active=eq.true&order=price_y.asc`,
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

const rows = (await fetchChatRows()).filter((r) => r.price_unit === 'message');

const netPerY = cheapestYRate() * REVENUE_KEEP;
const rubCost = (usd: number) => usd * RUB_PER_USD * COST_FACTOR;
const costY = (usd: number) => rubCost(usd) / netPerY;
const margin = (revenueY: number, usd: number) =>
  (revenueY * netPerY) / rubCost(usd);
const f = (n: number, digits = 2) => n.toFixed(digits);
const pct = (n: number) => `${(n * 100).toFixed(0)}%`;
const RUB = (n: number) => `${f(n)} ₽`;

interface ModelAudit {
  row: Row;
  inputRate: number;
  outputRate: number;
  scenarios: Array<{
    scenario: Scenario;
    usd: number;
    rub: number;
    y: number;
    priceMargin: number;
    priceY: number;
  }>;
}

const audits: ModelAudit[] = [];

for (const row of rows) {
  const cost = modelCost(row.provider, row.api_id);
  if (!cost?.inputUsdPer1m || !cost.outputUsdPer1m) continue;

  const priceY = Number(row.price_y) || 0;
  audits.push({
    row,
    inputRate: cost.inputUsdPer1m,
    outputRate: cost.outputUsdPer1m,
    scenarios: SCENARIOS.map((scenario) => {
      const usd =
        (scenario.input / 1_000_000) * cost.inputUsdPer1m! +
        (scenario.output / 1_000_000) * cost.outputUsdPer1m!;
      return {
        scenario,
        usd,
        rub: rubCost(usd),
        y: costY(usd),
        priceMargin: margin(priceY, usd),
        priceY,
      };
    }),
  });
}

if (audits.length === 0) {
  console.error('В каталоге нет активных текстовых моделей со ставками за токены');
  process.exit(2);
}

const typicalIndex = SCENARIOS.findIndex((s) => s.id === 'typical');
const maxIndex = SCENARIOS.findIndex((s) => s.id === 'max');

console.log('\nАудит текстовых моделей по фактическим токенам');
console.log(
  `Курс ${RUB_PER_USD} ₽/$ · налог ${pct(FEES.tax)} · эквайринг ${pct(
    FEES.acquiring,
  )} · FX ${pct(FEES.fx)} · сбои ${pct(FEES.failed)}`,
);
console.log(
  `Чистыми с Y: ${f(netPerY, 2)} ₽ (${f(cheapestYRate(), 2)} ₽ за Y на 300 Y Pro)`,
);
console.log(
  `Порог минимума: ×${f(1 + MIN_MARGIN, 2)} после налога, эквайринга, FX и сбоев`,
);
console.log(
  `Сценарии: ${SCENARIOS.map((s) => `${s.label} ${s.input}/${s.output} ток.`).join(' · ')}\n`,
);

/* ─────────── 1. Себестоимость сообщения по сценариям ─────────── */

console.log('=== 1. Себестоимость одного сообщения, ₽ ===\n');
console.log(
  'модель'.padEnd(38) +
    'ставка $/1M'.padEnd(16) +
    SCENARIOS.map((s) => s.label.padStart(12)).join(''),
);
console.log('─'.repeat(38 + 16 + SCENARIOS.length * 12));
for (const a of audits) {
  console.log(
    `${a.row.provider}:${a.row.api_id}`.padEnd(38) +
      `${f(a.inputRate, 2)}/${f(a.outputRate, 2)}`.padEnd(16) +
      a.scenarios
        .map((s) => `${f(s.rub)} ₽`.padStart(12))
        .join(''),
  );
}

/* ─────────── 2. Цена сверх бюджета ─────────── */

console.log('\n=== 2. Цена сверх бюджета: price_y против себестоимости ===\n');
console.log(
  'модель'.padEnd(38) +
    'цена'.padStart(7) +
    'марж.тип'.padStart(11) +
    'марж.max'.padStart(11) +
    'мин.цена max'.padStart(15) +
    '  вердикт',
);
console.log('─'.repeat(104));

let priceLoss = 0;
let priceBelowMin = 0;
let overpriced = 0;

for (const a of audits) {
  const typical = a.scenarios[typicalIndex];
  const max = a.scenarios[maxIndex];
  const worst = Math.min(typical.priceMargin, max.priceMargin);
  const floor = breakEvenForCost(max.usd);
  let verdict = 'в норме';
  if (worst < 1) {
    verdict = 'УБЫТОК';
    priceLoss += 1;
  } else if (worst < 1 + MIN_MARGIN) {
    verdict = 'ниже минимума';
    priceBelowMin += 1;
  } else if (worst > 5) {
    verdict = `высокая маржа ×${f(worst, 1)}`;
    overpriced += 1;
  }
  console.log(
    `${a.row.provider}:${a.row.api_id}`.padEnd(38) +
      `${f(typical.priceY, 0)} Y`.padStart(7) +
      `×${f(typical.priceMargin, 1)}`.padStart(11) +
      `×${f(max.priceMargin, 1)}`.padStart(11) +
      `${floor} Y`.padStart(15) +
      `  ${verdict}`,
  );
}

/* ─────────── 3. Подарок Y чата: сколько реплик покрывает ─────────── */

console.log('\n=== 3. Бесплатный бонус и квота подписки: реплик в месяц ===\n');
console.log(
  'Бесплатный бонус 1 Y/день всем + квота подписки Yume +2, Pro +6. Итого: Free 1, Yume 3, Pro 7 Y/день = до 30/90/210 Y в месяц, если тратить каждый день. Дневного бюджета нет.',
);
console.log(
  `Подарок копится до ${GIFT_CHAT_CAP_Y.free}/${GIFT_CHAT_CAP_Y.yume}/${GIFT_CHAT_CAP_Y.pro} Y (Free/Yume/Pro), остаток сгорает в начале месяца; квота подписки и купленный Y не сгорают.\n`,
);
const quotaKopecksPerMonth = (plan: 'free' | 'yume' | 'pro') =>
  dailyChatAllowanceY(plan) * 100 * 30;

/** Реплик в месяц: подарок / цена реплики (минимум 1 копейка). */
const messagesPerMonth = (budget: number, rub: number) =>
  Math.max(0, Math.floor(budget / Math.max(1, Math.ceil(rub * 100))));

for (const scenario of [SCENARIOS[typicalIndex], SCENARIOS[maxIndex]]) {
  console.log(
    `\nСценарий «${scenario.label}»: ${scenario.input} входа + ${scenario.output} выхода`,
  );
  console.log(
    'модель'.padEnd(42) +
      'коп./репл.'.padStart(12) +
      'Free'.padStart(10) +
      'Yume'.padStart(10) +
      'Pro'.padStart(10),
  );
  console.log('─'.repeat(42 + 12 + 30));

  const rowsForScenario = audits
    .map((a) => ({
      a,
      rub: a.scenarios[SCENARIOS.indexOf(scenario)].rub,
    }))
    .sort((x, y) => x.rub - y.rub);
  // Все дешёвые позиции + модели без цензуры + три самых дорогих:
  // середина не нужна для решения, а «без цензуры» спрашивают отдельно.
  const attention = rowsForScenario.filter(({ a }) =>
    /abliterated|uncensored/i.test(a.row.api_id),
  );
  const shownMap = new Map<string, (typeof rowsForScenario)[number]>();
  for (const row of [
    ...rowsForScenario.slice(0, 12),
    ...attention,
    ...rowsForScenario.slice(-3),
  ]) {
    shownMap.set(`${row.a.row.provider}:${row.a.row.api_id}`, row);
  }
  for (const { a, rub } of shownMap.values()) {
    const kopecks = Math.max(1, Math.ceil(rub * 100));
    console.log(
      `${a.row.provider}:${a.row.api_id}`.slice(0, 42).padEnd(42) +
        String(kopecks).padStart(12) +
        String(messagesPerMonth(quotaKopecksPerMonth('free'), rub)).padStart(10) +
        String(messagesPerMonth(quotaKopecksPerMonth('yume'), rub)).padStart(10) +
        String(messagesPerMonth(quotaKopecksPerMonth('pro'), rub)).padStart(10),
    );
  }
}

const cheapTypical = audits.reduce(
  (best, a) =>
    a.scenarios[typicalIndex].rub < best.scenarios[typicalIndex].rub ? a : best,
  audits[0],
);
const typicalScenario = SCENARIOS[typicalIndex];
console.log(
  `\nСамая дешёвая реплика (${cheapTypical.row.api_id}): ` +
    `${RUB(cheapTypical.scenarios[typicalIndex].rub)} при ` +
    `${typicalScenario.input}/${typicalScenario.output}. ` +
    'Это верхняя граница числа сообщений, а не обещание для любой модели.',
);
console.log(
  'Ориентир интерфейса — 2 копейки за дешёвую реплику: ' +
    `Free ${messagesPerMonth(quotaKopecksPerMonth('free'), 0.02)}, ` +
    `Yume ${messagesPerMonth(quotaKopecksPerMonth('yume'), 0.02)}, ` +
    `Pro ${messagesPerMonth(quotaKopecksPerMonth('pro'), 0.02)} реплик/мес.`,
);

/* ─────────── 4. Итоги ─────────── */

console.log('\n=== 4. Итоги ===\n');
console.log(`Моделей проверено: ${audits.length}`);
console.log(
  `Цены моделей: убыточных ${priceLoss}, ниже минимума ${priceBelowMin}, ` +
    `высокая маржа >×5 ${overpriced}`,
);
console.log(
  'Высокая маржа у дешёвых моделей — это минимум 1 Y: дробных цен нет, ' +
    'поэтому снизить их ниже одного Y нельзя.',
);

const tightest = [...audits]
  .map((a) => ({
    model: `${a.row.provider}:${a.row.api_id}`,
    m: a.scenarios[maxIndex].priceMargin,
    price: a.scenarios[maxIndex].priceY,
    rub: a.scenarios[maxIndex].rub,
  }))
  .sort((x, y) => x.m - y.m)[0];

if (tightest) {
  console.log(
    `\nСамая тонкая позиция: ${tightest.model} — ${tightest.price} Y, ` +
      `себестоимость ${RUB(tightest.rub)}, маржа ×${f(tightest.m, 2)}`,
  );
}

const maxScenario = audits.reduce(
  (worst, a) =>
    a.scenarios[maxIndex].rub > worst.rub
      ? { model: `${a.row.provider}:${a.row.api_id}`, rub: a.scenarios[maxIndex].rub }
      : worst,
  { model: audits[0].row.api_id, rub: 0 },
);
const replies = (plan: 'free' | 'yume' | 'pro') =>
  messagesPerMonth(quotaKopecksPerMonth(plan), maxScenario.rub);
console.log(
  `\nДороже всего полный контекст: ${maxScenario.model} — ` +
    `${RUB(maxScenario.rub)} за реплику; ответов из бонуса и квоты: ` +
    `Free ${replies('free')}, Yume ${replies('yume')}, Pro ${replies('pro')}.`,
);

process.exit(priceLoss > 0 || priceBelowMin > 0 ? 1 : 0);
