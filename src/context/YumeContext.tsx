/**
 * Баланс Yume-токенов и квота сообщений — СЕРВЕРНЫЕ.
 *
 * Раньше всё лежало в localStorage, поэтому баланс и квоту можно было
 * подделать из DevTools. Теперь источник правды — таблицы user_wallets /
 * wallet_events и RPC wallet_* в Supabase, а клиент только показывает
 * последний снимок и просит сервер что-то изменить (env
 * `functions/v1/wallet-api`). localStorage хранит лишь кэш снимка для
 * мгновенного рендера — тратить из него нельзя.
 *
 * Что осталось на клиенте: отображение недельной квоты (по серверному
 * weekUnlocked), цена сообщения для подписи и тарифные константы для UI.
 * Все списания, начисления и проверки лимитов делает сервер.
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { PLANS, chatPriceFor, type PlanId } from '@/constants/economy';
import {
  fetchWallet,
  walletAction,
  type WalletActionResult,
  type WalletSnapshot,
} from '@/services/wallet';
import { getAdminPassword } from '@/utils/admin';

const LS_CACHE = 'yume:wallet-cache:v1';

/**
 * Старые ключи локального кошелька. Они больше не читаются, но могли остаться
 * у вернувшихся пользователей — один раз чистим, чтобы DevTools не показывал
 * «второй баланс» и никто не думал, что им можно платить.
 */
const LEGACY_KEYS = [
  'yume:balance',
  'yume:earned',
  'yume:welcome-given',
  'yume:last-claim-day',
  'yume:scale',
  'yume:plan',
  'yume:chat-quota',
];

/** Награду забирают раз в день — сервер проверяет дату сам. */
export const CLAIM_INTERVAL_DAYS = 1;

/** Результат покупки пака сообщений: либо списано, либо не хватает/сеть. */
export type ChatBuyResult =
  | { ok: true; costY: number }
  | { ok: false; need: number; error?: 'network' | 'unconfigured' };

export interface ChatQuota {
  /** Сколько единиц доступно прямо сейчас (неделя + купленное). */
  freeLeft: number;
  /** Всего доступно единиц без покупки: недельная квота + купленное. */
  freeTotal: number;
  /** Осталось от недельной квоты (сгорает в понедельник). */
  weekLeft: number;
  /** Недельная квота тарифа. */
  weekTotal: number;
  /** Сколько из недельной квоты уже открыто по дням. */
  weekUnlocked: number;
  /** Купленные единицы (не сгорают и не имеют потолка). */
  paid: number;
  /** Цена сообщения сверх бесплатного (для подписи). */
  costY: number;
  /** Заработанные Y (часть баланса). */
  earnedY: number;
  /** Купленные Y (часть баланса). */
  boughtY: number;
  /** Потолок заработанных Y на текущем тарифе. */
  earnedYCap: number;
  /** Потолок достигнут: недельные Y не начисляются, пока не потратишь. */
  yStalled: boolean;
}

export interface ClaimState {
  /** Забор доступен прямо сейчас (сегодня ещё не забирали). */
  ready: boolean;
  /** Сколько дней осталось до возможности забрать (0 = готово). */
  daysLeft: number;
  /** Сколько Y даёт сегодняшняя порция (до потолка тарифа). */
  nextY: number;
  /** Дневная порция без учёта потолка — для подписи «+N Y в день». */
  dailyY: number;
  /** Сколько сообщений даёт неделя тарифа. */
  nextMessages: number;
  /** Потолок заработанных Y не даёт начислить весь пакет. */
  yStalled: boolean;
}

interface YumeContextValue {
  balance: number;
  claim: ClaimState;
  /** Активный тариф (подписка). Хранится на сервере. */
  plan: PlanId;
  /** Недельная квота чата и цена сверх неё. */
  chat: ChatQuota;
  /** Купить пакет сообщений по id пака (цену проверяет сервер). */
  buyChatMessages: (packId: string) => Promise<ChatBuyResult>;
  /** Сменить тариф. Только админ (пароль из админ-сессии). */
  setPlan: (next: PlanId) => Promise<boolean>;
  /** Списать Y. Возвращает квитанцию (spendId) либо null — не хватает/сеть. */
  spend: (amount: number, reason: string) => Promise<number | null>;
  /** Забрать дневную награду. true — начислено. */
  claimBonus: () => Promise<boolean>;
  /** Welcome теперь выдаёт сервер при первом снимке; метод оставлен совместимо. */
  welcomeIfNewUser: () => Promise<boolean>;
  /** Сброс кошелька устройства. Только админ. */
  resetBalance: () => Promise<void>;
  /** Вернуть Y по квитанции (сбой после списания). */
  refund: (spendId: number, reason: string) => Promise<void>;
  /** История операций (последние 30, с сервера). */
  history: readonly SpendRecord[];
  /** Перечитать снимок с сервера. */
  refresh: () => Promise<void>;
}

export interface SpendRecord {
  amount: number; // положительное — списание, отрицательное — начисление
  reason: string;
  at: string; // ISO
}

const YumeContext = createContext<YumeContextValue | null>(null);

function nonNeg(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** Кэш последнего снимка — только для первого рендера, не для трат. */
function readCache(): WalletSnapshot | null {
  try {
    const raw = window.localStorage.getItem(LS_CACHE);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as WalletSnapshot;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function writeCache(snapshot: WalletSnapshot): void {
  try {
    window.localStorage.setItem(LS_CACHE, JSON.stringify(snapshot));
  } catch {
    /* приватный режим — просто не кэшируем */
  }
}

function safePlan(value: unknown): PlanId {
  return value === 'yume' || value === 'pro' ? value : 'free';
}

/**
 * Сколько единиц недельной квоты открыто к этому моменту.
 * Оставлено для UI/документации; сервер считает то же самое в SQL.
 */
export function weekAllowance(total: number, at: Date = new Date()): number {
  if (!Number.isFinite(total) || total <= 0) return 0;
  const sinceMonday = (at.getDay() + 6) % 7;
  return Math.min(total, Math.round((total * (sinceMonday + 1)) / 7));
}

export function YumeProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<WalletSnapshot | null>(() => readCache());

  const applySnapshot = useCallback((next: WalletSnapshot | null | undefined) => {
    if (!next || typeof next !== 'object') return;
    writeCache(next);
    setSnapshot(next);
  }, []);

  const refresh = useCallback(async () => {
    try {
      applySnapshot(await fetchWallet());
    } catch {
      // Сеть упала — оставляем кэш; траты всё равно не пройдут без сервера.
    }
  }, [applySnapshot]);

  useEffect(() => {
    for (const key of LEGACY_KEYS) {
      try {
        window.localStorage.removeItem(key);
      } catch {
        /* приватный режим */
      }
    }
    void refresh();
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, 90_000);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.clearInterval(timer);
    };
  }, [refresh]);

  // ai-proxy списывает сообщение сам и присылает свежий снимок кошелька
  // вместе с ответом: обновляем баланс и квоту без отдельного запроса.
  useEffect(() => {
    const onWallet = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (!detail || typeof detail !== 'object') return;
      const candidate = detail as WalletSnapshot;
      if (typeof candidate.balance !== 'number' || !candidate.chat) return;
      applySnapshot(candidate);
    };
    window.addEventListener('yume:wallet', onWallet);
    return () => window.removeEventListener('yume:wallet', onWallet);
  }, [applySnapshot]);

  /** Общий путь мутаций: сервер возвращает новый снимок — применяем его. */
  const mutate = useCallback(
    async (
      action: string,
      payload: Record<string, unknown> = {},
      adminPassword?: string,
    ): Promise<WalletActionResult | null> => {
      try {
        const res = await walletAction(action, payload, adminPassword);
        if (res.snapshot) applySnapshot(res.snapshot);
        return res;
      } catch (e) {
        console.warn('[wallet]', action, e instanceof Error ? e.message : e);
        return null;
      }
    },
    [applySnapshot],
  );

  const plan = safePlan(snapshot?.plan);

  const chat = useMemo<ChatQuota>(() => {
    const weekTotal = snapshot?.chat?.weekTotal ?? PLANS[plan].weeklyMessages;
    const weekUnlocked = snapshot?.chat?.weekUnlocked ?? weekAllowance(weekTotal);
    const weekLeft = snapshot?.chat?.weekLeft ?? weekUnlocked;
    const paid = nonNeg(snapshot?.chat?.paid);
    const earnedY = nonNeg(snapshot?.earned);
    const earnedYCap = PLANS[plan]?.earnedYCap ?? 0;
    const balance = nonNeg(snapshot?.balance);
    return {
      freeLeft: weekLeft + paid,
      freeTotal: weekTotal + paid,
      weekLeft,
      weekTotal,
      weekUnlocked,
      paid,
      costY: chatPriceFor(plan),
      earnedY,
      boughtY: Math.max(0, balance - earnedY),
      earnedYCap,
      yStalled: earnedY >= earnedYCap,
    };
  }, [plan, snapshot]);

  const claim = useMemo<ClaimState>(() => {
    const c = snapshot?.claim;
    return {
      ready: Boolean(c?.ready),
      daysLeft: nonNeg(c?.daysLeft),
      nextY: nonNeg(c?.nextY),
      dailyY: nonNeg(c?.dailyY),
      nextMessages: nonNeg(c?.nextMessages) || PLANS[plan].weeklyMessages,
      yStalled: Boolean(c?.yStalled),
    };
  }, [plan, snapshot]);

  const buyChatMessages = useCallback(
    async (packId: string): Promise<ChatBuyResult> => {
      const res = await mutate('buy-chat', { pack: packId });
      if (!res) return { ok: false, need: 0, error: 'network' };
      if (!res.ok) return { ok: false, need: nonNeg(res.need) };
      return { ok: true, costY: nonNeg(res.costY) };
    },
    [mutate],
  );

  const spend = useCallback(
    async (amount: number, reason: string): Promise<number | null> => {
      if (!Number.isFinite(amount) || amount <= 0) return null;
      const res = await mutate('spend', { amount: Math.floor(amount), reason });
      if (!res?.ok) return null;
      return nonNeg(res.spendId) || null;
    },
    [mutate],
  );

  const refund = useCallback(
    async (spendId: number, reason: string): Promise<void> => {
      if (!spendId) return;
      await mutate('refund', { spendId, reason });
    },
    [mutate],
  );

  const claimBonus = useCallback(async (): Promise<boolean> => {
    const res = await mutate('claim');
    return Boolean(res?.ok);
  }, [mutate]);

  const setPlan = useCallback(
    async (next: PlanId): Promise<boolean> => {
      const password = getAdminPassword();
      if (!password) return false;
      const res = await mutate('set-plan', { plan: next }, password);
      return Boolean(res?.ok);
    },
    [mutate],
  );

  const resetBalance = useCallback(async (): Promise<void> => {
    const password = getAdminPassword();
    if (!password) return;
    await mutate('reset', {}, password);
  }, [mutate]);

  const welcomeIfNewUser = useCallback(async (): Promise<boolean> => false, []);

  const history = useMemo<readonly SpendRecord[]>(() => {
    const rows = snapshot?.history;
    if (!Array.isArray(rows)) return [];
    return rows.map((r) => ({
      amount: Number(r.amount) || 0,
      reason: typeof r.reason === 'string' ? r.reason : '',
      at: typeof r.at === 'string' ? r.at : '',
    }));
  }, [snapshot]);

  const value = useMemo(
    () => ({
      balance: nonNeg(snapshot?.balance),
      claim,
      plan,
      setPlan,
      chat,
      buyChatMessages,
      spend,
      claimBonus,
      welcomeIfNewUser,
      resetBalance,
      refund,
      history,
      refresh,
    }),
    [
      snapshot,
      claim,
      plan,
      setPlan,
      chat,
      buyChatMessages,
      spend,
      claimBonus,
      welcomeIfNewUser,
      resetBalance,
      refund,
      history,
      refresh,
    ],
  );

  return <YumeContext.Provider value={value}>{children}</YumeContext.Provider>;
}

export function useYume(): YumeContextValue {
  const ctx = useContext(YumeContext);
  if (!ctx) throw new Error('useYume must be used within YumeProvider');
  return ctx;
}
