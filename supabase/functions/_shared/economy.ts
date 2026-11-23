/**
 * Экономика Yume — единственный источник правды для цен, наград и тарифов.
 *
 * Модель (ноябрь 2026):
 *   • **Y генерации — деньги.** Продаются паками по 2,6–3 ₽ за Y (крупнее пак —
 *     дешевле). Каждая генерация стоит Y, поэтому выбор модели — денежное
 *     решение. Цена в Y собрана так, чтобы даже самый дешёвый проданный Y
 *     покрывал себестоимость с запасом 15% после налога, эквайринга и FX.
 *   • **Подписка — про чат.** Она не продаёт Y генерации, а даёт суточный
 *     бюджет себестоимости чата (0,5 / 3,5 / 10 ₽ в день) и доступ к классу
 *     моделей. Yume открывает средние модели, Pro — дорогие (видео, 4K,
 *     флагманы). Скидок на паки нет: цена одна для всех, иначе непонятно,
 *     сколько стоит пак на твоём тарифе.
 *   • **Чат платный по факту токенов, а не по ярлыку модели.** До провайдера
 *     резервируется верхняя оценка, после ответа списывается фактическая
 *     себестоимость по `usage`. Поэтому дешёвая модель даёт десятки реплик,
 *     а флагман на длинном контексте съедает весь дневной бюджет за одну-две.
 *     Неиспользованный бюджет не переносится на завтра.
 *   • **Два кошелька.** Y генерации (`balance`) тратится только в студии.
 *     Y чата (`chat_balance`) покупается отдельно за Y генерации и не
 *     сгорает: 1 Y покрывает 100 копеек себестоимости одной реплики.
 *   • **Один ежедневный подарок**: 1 бесплатная картинка в 1K + 1 Y
 *     чата и стрик. Кнопка одна, дата одна. Бесплатный Y чата копится до
 *     потолка тарифа (Free 7, Yume 15, Pro 25) и сгорает в начале месяца;
 *     купленный Y чата и квота подписки не сгорают. Заработанные Y генерации
 *     копятся до потолка тарифа (15/25/40); купленные не ограничены.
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

/** Розничная цена Y генерации в рублях (минимальный пакет). */
export const Y_RETAIL_RUB = 3;

/** Розничная цена Y чата: реплика дешевле картинки, поэтому и Y дешевле. */
export const CHAT_Y_RETAIL_RUB = 2;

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
 * Floor-курс для цен в Y: исторически худший курс 2,37 ₽ за Y (старый пак
 * 840 ₽ со скидкой). Сейчас самый дешёвый Y генерации — 2,60 ₽, поэтому
 * каталог только выигрывает в марже. Оставлен как запас на будущие акции и
 * совместимость с уже задеплоенными edge-функциями.
 */
export const PRICE_FLOOR_RATE_RUB = 2.37;

/**
 * Floor для музыки: у провайдера фиксированная цена за трек, а Y продаётся
 * паками 3,00/2,80/2,60 ₽. Считаем по текущему минимальному Y 2,60 ₽, чтобы
 * входной пакет не переплачивал за скидку, которой сейчас нет.
 */
export const MUSIC_PRICE_FLOOR_RATE_RUB = 2.6;

export function cheapestYRate(): number {
  return PRICE_FLOOR_RATE_RUB;
}

/**
 * Цена, ниже которой генерацию продавать нельзя: MIN_MARGIN прибыли после
 * налога, эквайринга, FX и сбоев — при floor-курсе Y (по умолчанию 2,37 ₽,
 * для музыки передаём 2,60 ₽). Единственная формула для price_y.
 */
export function breakEvenForCost(costUsd: number, floorRate = PRICE_FLOOR_RATE_RUB): number {
  if (!Number.isFinite(costUsd) || costUsd <= 0) return 1;
  const costRub = costUsd * RUB_PER_USD * COST_FACTOR;
  const perY = floorRate * REVENUE_KEEP;
  return Math.max(1, Math.ceil((costRub * (1 + MIN_MARGIN)) / perY));
}

/** Цена из себестоимости: то же, что безубыточная, — дешевле не продаём. */
export function priceForCost(costUsd: number, floorRate = PRICE_FLOOR_RATE_RUB): number {
  return breakEvenForCost(costUsd, floorRate);
}

/**
 * Во сколько раз цена покрывает себестоимость в рублях ПОСЛЕ налога и
 * эквайринга: 1 = в ноль, 2 = двойная, меньше 1 — убыток.
 *
 * Считаем по floor-курсу (2,37 ₽; для музыки — 2,60 ₽), а не по розничным
 * 3 ₽: иначе админка показывала бы красивую маржу там, где покупатель
 * большого пака уже уводит позицию в минус.
 */
export function marginRatio(
  priceY: number,
  costUsd: number,
  floorRate = PRICE_FLOOR_RATE_RUB,
): number | null {
  if (!Number.isFinite(costUsd) || costUsd <= 0) return null;
  const revenue = priceY * floorRate * REVENUE_KEEP;
  return revenue / (costUsd * RUB_PER_USD * COST_FACTOR);
}

/** Единый бонус новичку: Y генерации и Y чата. */
export const WELCOME_BONUS_Y = 10;
export const WELCOME_BONUS_CHAT_Y = 7;

export type PlanId = 'free' | 'yume' | 'pro';

/** Период подписки: неделя дешевле на пробу, месяц — выгоднее в день. */
export type PlanPeriod = 'week' | 'month';

/** Ярус модели из каталога (ai_models.tier). */
export type ModelTier = 'free' | 'yume' | 'yumePro' | null;

export interface Plan {
  id: PlanId;
  /** Цена за период, ₽. У Free — 0. */
  prices: Record<PlanPeriod, number>;
  /**
   * Легаси-размер недельного пакета Y. Текущий `wallet_claim` его не
   * начисляет (`grant: 0`); поле осталось для старого бандла, SQL и
   * стресс-теста `econ-audit` на случай возврата пакета.
   */
  weeklyY: number;
  /**
   * Легаси-эквивалент недельной квоты чата в Y. Живого суточного лимита
   * больше нет: чат тратит только накопленный запас Y чата. Поле оставлено
   * для старого бандла, SQL `wallet_plan_values` и миграций.
   */
  weeklyChatY: number;
  /**
   * Мягкий потолок ЗАРАБОТАННЫХ Y (welcome, недельный пакет). Купленные Y не
   * ограничены и не сгорают. Ограничивает мультиаккаунтинг: с одного аккаунта
   * больше потолка не накопить, а уже накопленное при понижении тарифа
   * остаётся лежать и не сжигается.
   */
  earnedYCap: number;
  /**
   * Скидка на генерации (0..1). Сейчас у всех тарифов 0: скидка путала
   * цену и почти не работала на ценниках в 1–3 Y. Поле оставлено для
   * совместимости с SQL и будущих акций.
   */
  discount: number;
  /** Скидка на паки Y (0..1). Сейчас 0 — цена пака одна на всех тарифах. */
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
    // 1 Y чата в день даёт wallet_claim, а не weeklyY. weeklyY — легаси.
    weeklyY: 7,
    weeklyChatY: 35,
    earnedYCap: 15,
    discount: 0,
    packDiscount: 0,
    tierRank: 0,
  },
  yume: {
    id: 'yume',
    prices: { week: 39, month: 150 },
    // Подарок Y чата по тарифу: Yume 2 в день; weeklyY — легаси.
    weeklyY: 14,
    weeklyChatY: 49,
    earnedYCap: 25,
    // Скидок нет: они путали цену («сколько стоит пак на моём тарифе?»)
    // и почти не работали на ценниках в 1–3 Y. Ценность тарифа — модели
    // и ежедневный подарок Y чата, а не скидочная арифметика.
    discount: 0,
    packDiscount: 0,
    tierRank: 1,
    highlight: true,
  },
  pro: {
    id: 'pro',
    prices: { week: 149, month: 499 },
    // Подарок Y чата по тарифу: Pro 3 в день; weeklyY — легаси.
    weeklyY: 21,
    weeklyChatY: 105,
    earnedYCap: 40,
    discount: 0,
    packDiscount: 0,
    tierRank: 2,
  },
};

/** Порядок тарифов для карточек и сравнения. */
export const PLAN_ORDER: PlanId[] = ['free', 'yume', 'pro'];

export function planRank(id: PlanId): number {
  return PLANS[id]?.tierRank ?? 0;
}

/**
 * Две отдельные витрины: генерация и чат. Смешанный пак 15+30 за 90 ₽
 * выглядел как «6 ₽ за Y генерации», поэтому цену генерации было невозможно
 * сравнить с рынком. Теперь у каждого кошелька свой прайс и объём.
 */
export interface GenPack {
  id: string;
  /** Сколько Y генерации в пакете. */
  y: number;
  /** Базовая цена, ₽ (до скидки тарифа). */
  rub: number;
  popular?: boolean;
}

/**
 * Генерация: 3,00 / 2,80 / 2,60 ₽ за Y. Это выше floor-курса 2,37 ₽,
 * поэтому видео, музыка и 4K остаются в плюсе даже на крупном паке.
 *
 * Паки покупаются за Y генерации (оплата рублями ещё не подключена), а не
 * за рубли: так витрина честная уже сейчас. Y чата не сгорает и тратится
 * из накопленного запаса; дневного бюджета нет.
 */
export const GEN_Y_PACKS: readonly GenPack[] = [
  { id: 'gen-start', y: 30, rub: 90 },
  { id: 'gen-plus', y: 100, rub: 280, popular: true },
  { id: 'gen-pro', y: 300, rub: 780 },
];

/** Цена пака с учётом скидки тарифа (округление до 5 ₽ вниз). */
export function packPriceFor(
  pack: { rub: number },
  plan: PlanId,
): number {
  const off = PLANS[plan]?.packDiscount ?? 0;
  return Math.max(0, Math.floor((pack.rub * (1 - off)) / 5) * 5);
}

/** Сколько стоит один Y генерации в пакете на этом тарифе. */
export function pricePerYFor(pack: GenPack, plan: PlanId): number {
  return packPriceFor(pack, plan) / pack.y;
}

/** 1 Y чата = 100 копеек покрытия себестоимости реплики. */
export const CHAT_MESSAGE_COST_Y = 1;

/**
 * Бесплатный ежедневный бонус Y чата: 1 Y на всех тарифах. Он забирается
 * кнопкой «Подарок» и копится только до `GIFT_CHAT_CAP_Y` тарифа; остаток
 * сгорает в начале календарного месяца. Число продублировано в SQL.
 */
export const FREE_CHAT_GIFT_Y = 1;

/** Потолок накопления бесплатного подарка Y чата, Y. */
export const GIFT_CHAT_CAP_Y: Record<PlanId, number> = {
  free: 7,
  yume: 15,
  pro: 25,
};

export function giftChatCapY(plan: PlanId): number {
  return GIFT_CHAT_CAP_Y[plan] ?? GIFT_CHAT_CAP_Y.free;
}
export const CHAT_GIFT_Y: Record<PlanId, number> = {
  free: FREE_CHAT_GIFT_Y,
  yume: FREE_CHAT_GIFT_Y,
  pro: FREE_CHAT_GIFT_Y,
};

/**
 * Дополнительная ежедневная квота подписки. Начисляется автоматически
 * (без кнопки) в `wallet_accrue_subscription_chat`: Yume +2, Pro +6.
 * Число продублировано в SQL.
 */
export const SUBSCRIPTION_CHAT_Y: Record<PlanId, number> = {
  free: 0,
  yume: 2,
  pro: 6,
};

export function chatGiftY(plan: PlanId): number {
  return CHAT_GIFT_Y[plan] ?? CHAT_GIFT_Y.free;
}

export function subscriptionChatY(plan: PlanId): number {
  return SUBSCRIPTION_CHAT_Y[plan] ?? 0;
}

/** Сколько всего Y чата в день доступно на тарифе: бонус + квота подписки. */
export function dailyChatAllowanceY(plan: PlanId): number {
  return chatGiftY(plan) + subscriptionChatY(plan);
}

/** Сколько ещё бесплатного подарка влезет в потолок тарифа. */
export function giftChatRoomY(plan: PlanId, giftY: number): number {
  return Math.max(0, giftChatCapY(plan) - Math.max(0, giftY));
}

/**
 * Деньги Y с копейками: 0 → «0.00», 34.5 → «34.50». Y привязан к рублю,
 * поэтому все балансы показываем с двумя знаками, а не целыми.
 */
export function formatY(value: number): string {
  const n = Number(value);
  return (Number.isFinite(n) ? Math.round(n * 100) / 100 : 0).toFixed(2);
}

/**
 * Сумма для бюджета/лимита: целые Y без «.00», а копейки — двумя знаками.
 * 1000 копеек → «10 Y», 350 копеек → «3.50 Y», 50 копеек → «0.50 Y».
 */
export function formatYBudget(value: number): string {
  const n = Number(value);
  const rounded = Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
}

/** Пак Y чата: сколько Y чата даёт и сколько Y генерации стоит. */
export interface ChatYPack {
  id: string;
  /** Y чата в пакете (не сгорают). */
  y: number;
  /** Цена в Y генерации. */
  costY: number;
  popular?: boolean;
}

/**
 * Y чата продаётся отдельно от подписки: 50 / 175 / 550 за 30 / 100 / 300 Y
 * генерации. Один Y чата ≈ 2 ₽, один Y генерации ≈ 3 ₽, поэтому обмен
 * 1 к 1,5–1,8 выгоднее покупателю, чем прямой пересчёт по курсу.
 */
export const CHAT_Y_PACKS: readonly ChatYPack[] = [
  { id: 'chat-50', y: 50, costY: 30 },
  { id: 'chat-175', y: 175, costY: 100, popular: true },
  { id: 'chat-550', y: 550, costY: 300 },
];

/** Базовая цена реплики чата на тарифе (с учётом скидки). */
export function chatPriceFor(plan: PlanId): number {
  return priceFor(CHAT_MESSAGE_COST_Y, plan);
}

/** Цена тарифа за выбранный период. */
export function planPrice(id: PlanId, period: PlanPeriod): number {
  return PLANS[id]?.prices?.[period] ?? 0;
}

/**
 * Сколько Y стоит тариф. Витрина и подписка говорят на одной валюте с
 * остальным сайтом: 1 Y ≈ 3 ₽, округление вверх до целого Y. Внутренние
 * расчёты и будущая оплата по-прежнему идут от рублёвого `prices`.
 */
export const PLAN_Y_RATE = 3;

export function planPriceY(id: PlanId, period: PlanPeriod): number {
  const rub = planPrice(id, period);
  return rub > 0 ? Math.ceil(rub / PLAN_Y_RATE) : 0;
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
export function priceFor(
  baseY: number,
  plan: PlanId,
  costUsd?: number | null,
  floorRate = PRICE_FLOOR_RATE_RUB,
): number {
  if (!Number.isFinite(baseY) || baseY <= 0) return 0;
  const discount = PLANS[plan]?.discount ?? 0;
  const discounted = Math.max(1, Math.round(baseY * (1 - discount)));
  if (!costUsd || costUsd <= 0) return discounted;
  return Math.max(discounted, breakEvenForCost(costUsd, floorRate));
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
 * Сколько Y генерации даёт один день подарка (dayIndex: 0 — понедельник).
 *
 * Награда выдаётся ежедневно, а не раз в 7 дней: смысл пакета — повод заходить
 * каждый день, а не один заход в неделю. Сумма за семь дней равна weeklyY:
 * остаток от деления раздаётся по дням. Новые значения делятся ровно:
 * 14 Y — по 2 в день, 21 — по 3, 35 — по 5.
 */
export function dailyRewardY(plan: PlanId, dayIndex: number): number {
  if (!Number.isFinite(dayIndex) || dayIndex < 0 || dayIndex > 6) return 0;
  const total = PLANS[plan]?.weeklyY ?? 0;
  const cumulative = (d: number) => Math.round((total * (d + 1)) / 7);
  const before = dayIndex > 0 ? cumulative(dayIndex - 1) : 0;
  return Math.max(0, cumulative(dayIndex) - before);
}

/**
 * Легаси-оценка суточной квоты чата в старых Y. Новый чат её не использует:
 * единственный источник оплаты — накопленный запас Y чата.
 * Оставлено для старого UI, аудита и SQL-совместимости.
 */
export function dailyChatQuota(plan: PlanId): number {
  return Math.max(1, Math.round((PLANS[plan]?.weeklyChatY ?? 0) / 7));
}

/**
 * Легаси-дневной бюджет себестоимости чата в копейках: Free 0.5 ₽, Yume
 * 3.5 ₽, Pro 10 ₽. Живой чат его больше не тратит — он списывает только
 * накопленный запас Y чата. Оставлено для старых SQL-функций и аудита.
 */
export function dailyChatKopecks(plan: PlanId): number {
  return plan === 'pro' ? 1000 : plan === 'yume' ? 350 : 50;
}

/** Легаси-доля Y чата для старого UI и SQL; живой чат лимита не имеет. */
export function dailyChatRewardY(plan: PlanId, dayIndex: number): number {
  if (!Number.isFinite(dayIndex) || dayIndex < 0 || dayIndex > 6) return 0;
  return dailyChatQuota(plan);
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
