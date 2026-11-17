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
  balance: number;
  earned: number;
  plan: PlanId;
  chat: {
    week: string;
    /** Потрачено Y из недельного бюджета. */
    used: number;
    /** Старые купленные сообщения (1 единица = 1 реплика). */
    paid: number;
    /** Недельный Y-бюджет тарифа. */
    weekTotal: number;
    /** Сколько бюджета открыто ежедневным забором. */
    weekUnlocked: number;
    /** Остаток бюджета в Y. */
    weekLeft: number;
    /** Устаревшее поле; равно weekLeft. */
    total: number;
  };
  claim: {
    ready: boolean;
    daysLeft: number;
    nextY: number;
    dailyY: number;
    /** Сколько Y бюджета чата даёт сегодняшняя кнопка «Забрать». */
    nextChatY?: number;
    /** Дневная доля Y-бюджета без учёта забора. */
    dailyChatY?: number;
    yStalled: boolean;
    chatStalled?: boolean;
    claimedToday: boolean;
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
  /** Сколько Y бюджета чата начислено дневным забором. */
  grantChatY?: number;
  /** Сколько Y списано из недельного бюджета (не с баланса). */
  fromBudgetY?: number;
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
