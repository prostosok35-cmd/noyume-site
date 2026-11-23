/**
 * Клиент серверного кошелька (edge-function wallet-api).
 *
 * Баланс Y и недельный Y-бюджет чата больше не живут в localStorage: клиент
 * только показывает последний снимок сервера и просит его изменить. Паспорт —
 * device_key (как у чатов и квоты AI). Правка localStorage не даёт ни Y,
 * ни бюджета: все проверки в SQL-функциях wallet_*.
 */

import { getDeviceKey } from '@/services/chatStore';
import type { PlanId } from '@/constants/economy';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const SUPABASE_ANON_KEY =
  (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) ??
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined);

export interface WalletSnapshot {
  /** Y генерации — только студия. */
  balance: number;
  /** Общий запас Y чата — только реплики; подарок сгорает, паки нет. */
  chatBalance?: number;
  earned: number;
  plan: PlanId;
  chat: {
    /** День, к которому относится суточная квота (ISO). */
    day?: string;
    /** Вся суточная квота тарифа. */
    dayTotal?: number;
    /** Потрачено из суточной квоты. */
    dayUsed?: number;
    /** Остаток суточной квоты. */
    dayLeft?: number;
    /** День токенного бюджета (ISO). */
    costDay?: string;
    /** Дневной бюджет себестоимости в копейках. */
    costTotal?: number;
    /** Потрачено копеек себестоимости сегодня. */
    costUsed?: number;
    /** Остаток токенного бюджета в копейках. */
    costLeft?: number;
    /** Алиасы старого снимка: теперь суточные значения. */
    week: string;
    used: number;
    /** Старые купленные сообщения (1 единица = 1 реплика). */
    paid: number;
    /** Общий запас Y чата: подарок + паки + квота подписки. */
    balance?: number;
    weekTotal: number;
    weekUnlocked: number;
    weekLeft: number;
    /** Бесплатный остаток + купленный Y чата. */
    total: number;
    /** Бесплатный подарок в запасе, Y. */
    giftY?: number;
    /** Потолок подарка на тарифе (Free 7, Yume 15, Pro 25 Y). */
    giftCapY?: number;
    /** Сколько ещё можно накопить подарком до потолка. */
    giftRoomY?: number;
    /** Дата, когда остаток подарка сгорит (начало следующего месяца). */
    giftResetAt?: string;
    /** Купленный Y, welcome и квота подписки — не сгорают. */
    paidY?: number;
    /** Автоматическая квота подписки на сегодня (0/2/6 Y). */
    subscriptionDailyY?: number;
    /** Бесплатный бонус + квота подписки на сегодня (1/3/7 Y). */
    dailyTotalY?: number;
  };
  claim: {
    ready: boolean;
    daysLeft: number;
    nextY: number;
    dailyY: number;
    /** Бесплатный бонус Y чата, который выдаёт кнопка «Забрать» (1 Y). */
    nextChatY?: number;
    /** Бесплатный бонус Y чата в день — 1 Y на всех тарифах. */
    dailyChatY?: number;
    /** Автоматическая квота подписки на сегодня (0/2/6 Y). */
    subscriptionChatY?: number;
    /** Бесплатный бонус + квота подписки на сегодня (1/3/7 Y). */
    dailyTotalY?: number;
    /** Потолок подарка на тарифе (Free 7, Yume 15, Pro 25 Y). */
    giftCapY?: number;
    /** Сколько ещё можно накопить подарком до потолка. */
    giftRoomY?: number;
    /** Дата, когда остаток подарка сгорит (начало следующего месяца). */
    giftResetAt?: string;
    /** Дневной бюджет себестоимости чата в копейках. */
    dailyChatKopecks?: number;
    /** Бесплатная картинка дня ещё не потрачена. */
    imageReady?: boolean;
    /** Бесплатная картинка дня уже потрачена. */
    imageUsed?: boolean;
    yStalled: boolean;
    chatStalled?: boolean;
    claimedToday: boolean;
    /** День стрика: сколько дней подряд забирали подарок. */
    streak?: number;
    /** Сегодняшний подарок уже забран. */
    streakToday?: boolean;
    /** Алиасы старого снимка; сервер отдаёт их ещё один релиз. */
    nextMessages?: number;
    dailyMessages?: number;
    msgStalled?: boolean;
  };
  history: Array<{ amount: number; reason: string; at: string }>;
}

export interface WalletActionResult {
  error?: string;
  ok?: boolean;
  reason?: string;
  need?: number;
  /** Квитанция списания: только по ней сервер делает возврат. */
  spendId?: number;
  costY?: number;
  /** Сколько Y чата начислено ежедневным бесплатным бонусом (1 Y). */
  grantChatY?: number;
  /** Автоматическая квота подписки на сегодня (0/2/6 Y). */
  subscriptionChatY?: number;
  /** Бесплатный бонус + квота подписки на сегодня (1/3/7 Y). */
  dailyTotalY?: number;
  /** Сколько бесплатных картинок выдал подарок (0 или 1). */
  grantImage?: number;
  /** Сколько Y списано из бесплатного недельного лимита. */
  fromBudgetY?: number;
  /** Сколько Y списано из купленного кошелька чата. */
  fromChatBalance?: number;
  /** Алиас старого ответа. */
  grantMessages?: number;
  units?: number;
  fromWeek?: number;
  fromPaid?: number;
  messages?: number;
  snapshot?: WalletSnapshot;
  wallet?: WalletSnapshot;
}

function walletUrl(): string | null {
  if (!SUPABASE_URL) return null;
  return `${SUPABASE_URL.replace(/\/+$/, '')}/functions/v1/wallet-api`;
}

function headers(adminPassword?: string): HeadersInit {
  // Authorization всегда несёт публичный anon-ключ: так gateway edge-функций
  // одинаково пропускает и обычные, и админ-запросы. Пароль админа идёт
  // отдельным заголовком x-admin-password и проверяется внутри функции.
  return {
    'Content-Type': 'application/json',
    ...(SUPABASE_ANON_KEY
      ? { Authorization: `Bearer ${SUPABASE_ANON_KEY}`, apikey: SUPABASE_ANON_KEY }
      : {}),
    ...(adminPassword ? { 'x-admin-password': adminPassword } : {}),
    'x-device-key': getDeviceKey(),
  };
}

export function isWalletServerReady(): boolean {
  return Boolean(walletUrl() && SUPABASE_ANON_KEY);
}

/** Снимок кошелька с сервера. Бросает — вызывающий решает, что показать. */
export async function fetchWallet(): Promise<WalletSnapshot> {
  const url = walletUrl();
  if (!url) throw new Error('Кошелёк ещё не подключён — нужен Supabase-проект.');
  const res = await fetch(url, { method: 'GET', headers: headers() });
  const data = (await res.json().catch(() => null)) as WalletActionResult | null;
  if (!res.ok || !data?.wallet) {
    throw new Error(data?.error || `wallet-api вернул ${res.status}`);
  }
  return data.wallet;
}

/**
 * Действие с кошельком. Админ-пароль нужен только для set-plan/reset —
 * они меняют лимиты тарифа, поэтому сервер их иначе не принимает.
 */
export async function walletAction(
  action: string,
  payload: Record<string, unknown> = {},
  adminPassword?: string,
): Promise<WalletActionResult> {
  const url = walletUrl();
  if (!url) throw new Error('Кошелёк ещё не подключён — нужен Supabase-проект.');
  const res = await fetch(url, {
    method: 'POST',
    headers: headers(adminPassword),
    body: JSON.stringify({ action, ...payload }),
  });
  const data = (await res.json().catch(() => null)) as WalletActionResult | null;
  if (!res.ok) throw new Error(data?.error || `wallet-api вернул ${res.status}`);
  return data ?? {};
}
