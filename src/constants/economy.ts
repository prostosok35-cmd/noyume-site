/**
 * Экономика Yume — единственный источник правды для цен, наград и тарифов.
 *
 * Модель (окт 2026):
 *   • **Y — деньги.** Продаются паками по 3 ₽ за Y (крупнее пак — дешевле Y).
 *     Каждая генерация стоит Y, поэтому выбор модели — это денежное решение,
 *     а не «подписка открыла всё». Цена в Y всегда собрана так, чтобы даже
 *     самый дешёвый проданный Y (300 Y на Pro) покрывал себестоимость
 *     с запасом 15% после налога, эквайринга и FX.
 *   • **Подписка — пропуск, а не валюта.** Она не выдаёт много Y (иначе Y
 *     уходят по 1,5 ₽ при себестоимости 2,25 ₽ и активный подписчик в минусе),
 *     а даёт доступ к классу моделей, повышенную квоту чата и скидку на паки.
 *     Yume открывает средние модели, Pro — дорогие (видео, 4K, флагманы).
 *   • **Чат бесплатен в пределах НЕДЕЛЬНОЙ квоты** (сообщение стоит 3–13
 *     копеек), сверх квоты — по цене модели: базовая 1 Y, флагман 2 Y.
 *     Остаток недели сгорает в понедельник: это карманный лимит, а не кошелёк.
 *   • **Недельный пакет** — 10/12/20 Y раз в 7 дней. Заработанные Y копятся
 *     до потолка тарифа (15/25/40); купленные не ограничены и не сгорают.
 *
 * Шкала Y (v2): 1 Y = $0.04 в долларовом паритете, но продаём по 3 ₽ — то есть
 * чуть ниже паритета при курсе 90 ₽/$, поэтому маржа ×1.33, а не ×1.6.
 * Цены каталога считаются от себестоимости (см. `priceForCost`) и не меняются
 * от курса: меняется только прибыль.
 */

/** Курс и версия шкалы. */
export const Y_MONEY = {
  /** Версия шкалы: смена версии запускает пересчёт баланса в localStorage. */
  version: 'v2',
  /** Сколько старых Y помещается в один новый (для миграции баланса). */
  legacyDivisor: 20,
  /** 25 Y = $1 в долларовом паритете (якорь формулы цены). */
  yPerUsd: 25,
  /** $0.04 за 1 Y — якорь формулы, по нему выставлены price_y. */
  usdPerY: 0.04,
} as const;

/** Розничная цена Y в рублях (минимальный пакет). */
export const Y_RETAIL_RUB = 3;

/** Курс для расчётов себестоимости: ₽ за $1. */
export const RUB_PER_USD = 90;

/**
 * Сколько долларов приносит один проданный Y при рознице 3 ₽:
 * 3 ₽ / 90 = $0.0333. Оставлено для справки в UI и документации: сама цена
 * считается от реальной выручки за Y (см. `breakEvenForCost`).
 */
export const usdPerRetailY = Y_RETAIL_RUB / RUB_PER_USD;

/**
 * Накладные сверх себестоимости провайдера. Раньше их не учитывала ни формула
 * цены, ни админка: «маржа ×1.15» на деле была ×1.04 после налогов.
 */
export const FEES = {
  /** УСН 6% с оборота. */
  tax: 0.06,
  /** Эквайринг/СБП: 2.5–3.5%, берём худшее. */
  acquiring: 0.035,
  /** Конвертация и комиссия за оплату провайдеру сверх биржевого курса. */
  fx: 0.06,
  /** Доля генераций, которые падают; их оплачиваем, а Y возвращаем. */
  failed: 0.03,
} as const;

/** Сколько остаётся от рубля выручки после налога и эквайринга. */
export const REVENUE_KEEP = 1 - FEES.tax - FEES.acquiring;

/** Во сколько раз реальные затраты выше прайсовых из-за FX и сбоев. */
export const COST_FACTOR = (1 + FEES.fx) * (1 + FEES.failed);

/**
 * Минимальная маржа, которую не отдаём даже со скидкой тарифа
 * (15% сверх себестоимости с учётом налога, эквайринга и FX).
 */
export const MIN_MARGIN = 0.15;

/**
 * Самый дешёвый рубль за Y, который реально получает сайт: самый большой пак
 * на самом щедром тарифе. Любая цена в Y обязана отбиваться именно от него,
 * иначе покупатель большого пака уходит в минус на дорогих моделях.
 */
export function cheapestYRate(): number {
  const rates = Y_PACKS.map(
    (pack) => packPriceFor(pack, 'pro') / pack.y,
  ).filter((rate) => rate > 0);
  return rates.length > 0 ? Math.min(...rates) : Y_RETAIL_RUB;
}

/**
 * Цена, ниже которой генерацию продавать нельзя: MIN_MARGIN прибыли после
 * налога, эквайринга, FX и сбоев — при самом дешёвом курсе Y, который мы
 * продаём (см. `cheapestYRate`). Единственная формула для price_y.
 */
export function breakEvenForCost(costUsd: number): number {
  if (!Number.isFinite(costUsd) || costUsd <= 0) return 1;
  const costRub = costUsd * RUB_PER_USD * COST_FACTOR;
  const perY = cheapestYRate() * REVENUE_KEEP;
  return Math.max(1, Math.ceil((costRub * (1 + MIN_MARGIN)) / perY));
}

/** Цена из себестоимости: то же, что безубыточная, — дешевле не продаём. */
export function priceForCost(costUsd: number): number {
  return breakEvenForCost(costUsd);
}

/**
 * Во сколько раз цена покрывает себестоимость в рублях ПОСЛЕ налога и
 * эквайринга: 1 = в ноль, 2 = двойная, меньше 1 — убыток.
 */
export function marginRatio(priceY: number, costUsd: number): number | null {
  if (!Number.isFinite(costUsd) || costUsd <= 0) return null;
  const revenue = priceY * Y_RETAIL_RUB * REVENUE_KEEP;
  return revenue / (costUsd * RUB_PER_USD * COST_FACTOR);
}

/** Единый бонус новичку (в Y). */
export const WELCOME_BONUS_Y = 10;

export type PlanId = 'free' | 'yume' | 'pro';

/** Период подписки: неделя дешевле на пробу, месяц — выгоднее в день. */
export type PlanPeriod = 'week' | 'month';

/** Ярус модели из каталога (ai_models.tier). */
export type ModelTier = 'free' | 'yume' | 'yumePro' | null;

export interface Plan {
  id: PlanId;
  /** Цена за период, ₽. У Free — 0. */
  prices: Record<PlanPeriod, number>;
  /** Y в недельном пакете: начисляется при заборе раз в 7 дней. */
  weeklyY: number;
  /**
   * Сообщений чата в недельном пакете. Квота недельная: остаток сгорает
   * в понедельник 00:00 — это карманный лимит, а не второй кошелёк.
   */
  weeklyMessages: number;
  /**
   * Мягкий потолок ЗАРАБОТАННЫХ Y (welcome, недельный пакет). Купленные Y не
   * ограничены и не сгорают. Ограничивает мультиаккаунтинг: с одного аккаунта
   * больше потолка не накопить, а уже накопленное при понижении тарифа
   * остаётся лежать и не сжигается.
   */
  earnedYCap: number;
  /**
   * Скидка на генерации (0..1). Верхняя граница: на ценниках в 1–2 Y
   * округление съедает её, а ниже безубыточной цены скидку не даём —
   * поэтому в UI пишем «до −N%».
   */
  discount: number;
  /** Скидка на паки Y (0..1) — главный бонус тарифа. */
  packDiscount: number;

  /** Доступный ярус моделей. */
  tierRank: number;
  /** «Рекомендуемый» тариф для подсветки в UI. */
  highlight?: boolean;
}

/**
 * Тарифы. Порядок = порядок карточек в UI.
 * Yume — недорогой пропуск к среднему классу, Pro — к дорогому (видео, 4K,
 * флагманский чат). Y в подписке мало намеренно: основной доход — паки.
 */
export const PLANS: Record<PlanId, Plan> = {
  free: {
    id: 'free',
    prices: { week: 0, month: 0 },
    weeklyY: 10,
    weeklyMessages: 30,
    earnedYCap: 15,
    discount: 0,
    packDiscount: 0,
    tierRank: 0,
  },
  yume: {
    id: 'yume',
    prices: { week: 39, month: 149 },
    weeklyY: 10,
    weeklyMessages: 40,
    earnedYCap: 25,
    discount: 0.1,
    packDiscount: 0.1,
    tierRank: 1,
    highlight: true,
  },
  pro: {
    id: 'pro',
    prices: { week: 149, month: 499 },
    weeklyY: 20,
    weeklyMessages: 60,
    earnedYCap: 40,
    discount: 0.15,
    packDiscount: 0.15,
    tierRank: 2,
  },
};

/** Порядок тарифов для карточек и сравнения. */
export const PLAN_ORDER: PlanId[] = ['free', 'yume', 'pro'];

export function planRank(id: PlanId): number {
  return PLANS[id]?.tierRank ?? 0;
}

/**
 * Паки Y — основной способ получить токены. Цена за Y падает с объёмом:
 * 3,00 ₽ / 2,90 ₽ / 2,80 ₽. Подписка даёт ещё −10/−15%, то есть худший курс
 * (300 Y на Pro) — 2,37 ₽. Ниже него не работает ни одна цена (см.
 * `cheapestYRate`): скидка за объём перестаёт оплачивать дорогие модели.
 */
export interface YPack {
  id: string;
  /** Сколько Y в пакете. */
  y: number;
  /** Базовая цена, ₽ (до скидки тарифа). */
  rub: number;
  /** Подсветить как «выгодный». */
  popular?: boolean;
}

export const Y_PACKS: readonly YPack[] = [
  { id: 'start', y: 30, rub: 90 },
  { id: 'plus', y: 100, rub: 290, popular: true },
  { id: 'pro', y: 300, rub: 840 },
];

/** Цена пака с учётом скидки тарифа (округление до 5 ₽ вниз). */
export function packPriceFor(pack: YPack, plan: PlanId): number {
  const off = PLANS[plan]?.packDiscount ?? 0;
  return Math.max(0, Math.floor((pack.rub * (1 - off)) / 5) * 5);
}

/** Сколько стоит один Y в пакете на этом тарифе — для подписи «X ₽ за Y». */
export function pricePerYFor(pack: YPack, plan: PlanId): number {
  return packPriceFor(pack, plan) / pack.y;
}

/** Базовая цена сообщения чата, когда недельная квота исчерпана. */
export const CHAT_MESSAGE_COST_Y = 1;

/**
 * Пакеты сообщений: покупка впрок, когда недельная квота кончилась.
 *
 * Сообщение у провайдера стоит 3–20 копеек, поэтому продавать его за 1 Y
 * (3 ₽) было в 15–50 раз дороже себестоимости. Пакет опускает цену до
 * 0,08–0,12 ₽ за единицу: 100 сообщений = 4 Y (12 ₽). Дорогая модель в
 * каталоге стоит 2–3 Y и списывает столько же единиц из пака (сервер в
 * `wallet_spend_chat`), поэтому один ценник честно покрывает и дешёвую, и
 * дорогую модель.
 */
export interface ChatPack {
  id: string;
  /** Сколько единиц квоты даёт пак (дорогая модель тратит 2–3). */
  messages: number;
  /** Базовая цена в Y (до скидки тарифа). */
  y: number;
  /** Подсветить как «выгодный». */
  popular?: boolean;
}

export const CHAT_PACKS: readonly ChatPack[] = [
  { id: 'chat-100', messages: 100, y: 4, popular: true },
  { id: 'chat-300', messages: 300, y: 11 },
  { id: 'chat-1000', messages: 1000, y: 30 },
];

/** Цена пакета сообщений на тарифе. */
export function chatPackPrice(pack: ChatPack, plan: PlanId): number {
  return priceFor(pack.y, plan);
}

/** Цена сообщения чата на тарифе (с учётом скидки). */
export function chatPriceFor(plan: PlanId): number {
  return priceFor(CHAT_MESSAGE_COST_Y, plan);
}

/** Цена тарифа за выбранный период. */
export function planPrice(id: PlanId, period: PlanPeriod): number {
  return PLANS[id]?.prices?.[period] ?? 0;
}

/** Ярус модели приводим к числу: null и 'free' — базовый уровень. */
export function modelTierRank(tier: ModelTier): number {
  if (tier === 'yume') return 1;
  if (tier === 'yumePro') return 2;
  return 0;
}

/** Доступна ли модель на тарифе. */
export function isModelAllowed(tier: ModelTier, plan: PlanId): boolean {
  return modelTierRank(tier) <= planRank(plan);
}

/**
 * Сколько Y реально спишется: скидка тарифа, минимум 1 Y, но НИКОГДА ниже
 * безубыточной цены для известной себестоимости.
 *
 * Округление математическое, а не вниз: на ценниках в 2 Y.floor превращал
 * честные −10% в −50% (2 Y → 1 Y), то есть флагманский чат на Pro стоил
 * столько же, сколько дешёвый. Теперь скидка видна только там, где есть запас
 * по марже (музыка, 2K/4K, видео).
 */
export function priceFor(baseY: number, plan: PlanId, costUsd?: number | null): number {
  if (!Number.isFinite(baseY) || baseY <= 0) return 0;
  const discount = PLANS[plan]?.discount ?? 0;
  const discounted = Math.max(1, Math.round(baseY * (1 - discount)));
  if (!costUsd || costUsd <= 0) return discounted;
  return Math.max(discounted, breakEvenForCost(costUsd));
}

/** Y в недельном пакете тарифа. */
export function weeklyRewardY(plan: PlanId): number {
  return PLANS[plan]?.weeklyY ?? 0;
}

/**
 * Сколько Y из недельного пакета реально влезет в копилку заработанного:
 * выше `earnedYCap` начисление ждёт, но накопленное не сжигается.
 */
export function weeklyGrantFor(plan: PlanId, earnedY: number): number {
  const p = PLANS[plan] ?? PLANS.free;
  const room = Math.max(0, p.earnedYCap - Math.max(0, earnedY));
  return Math.min(p.weeklyY, room);
}

/**
 * Сколько Y даёт один день недельного пакета (dayIndex: 0 — понедельник).
 *
 * Награда выдаётся ежедневно, а не раз в 7 дней: смысл пакета — повод заходить
 * каждый день, а не один заход в неделю. Сумма за семь дней равна weeklyY:
 * остаток от деления раздаётся по дням, поэтому 10 Y — это 1, 2, 1, 2, 1, 2, 1,
 * а 20 Y — 3, 3, 3, 2, 3, 3, 3.
 */
export function dailyRewardY(plan: PlanId, dayIndex: number): number {
  if (!Number.isFinite(dayIndex) || dayIndex < 0 || dayIndex > 6) return 0;
  const total = PLANS[plan]?.weeklyY ?? 0;
  const cumulative = (d: number) => Math.round((total * (d + 1)) / 7);
  const before = dayIndex > 0 ? cumulative(dayIndex - 1) : 0;
  return Math.max(0, cumulative(dayIndex) - before);
}

/**
 * Дневная награда с учётом мягкого потолка заработанных Y: начисляем сколько
 * влезает, остальное не сгорает — человек потратит Y и заберёт награду позже.
 */
export function dailyGrantFor(plan: PlanId, earnedY: number, dayIndex: number): number {
  const p = PLANS[plan] ?? PLANS.free;
  const room = Math.max(0, p.earnedYCap - Math.max(0, earnedY));
  return Math.min(dailyRewardY(plan, dayIndex), room);
}

/** Сколько «сэкономлено» скидкой — для бейджа «до −N%» в интерфейсе. */
export function discountPercent(plan: PlanId): number {
  return Math.round((PLANS[plan]?.discount ?? 0) * 100);
}

/** Скидка на паки в процентах — для подписи под паком. */
export function packDiscountPercent(plan: PlanId): number {
  return Math.round((PLANS[plan]?.packDiscount ?? 0) * 100);
}
