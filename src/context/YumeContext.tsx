/**
 * Баланс Yume-токенов и недельный Y-бюджет чата — СЕРВЕРНЫЕ.
 *
 * Раньше всё лежало в localStorage, поэтому баланс и бюджет можно было
 * подделать из DevTools. Теперь источник правды — таблицы user_wallets /
 * wallet_events и RPC wallet_* в Supabase, а клиент только показывает
 * последний снимок и просит сервер что-то изменить (env
 * `functions/v1/wallet-api`). localStorage хранит лишь кэш снимка для
 * мгновенного рендера — тратить из него нельзя.
 *
 * Что осталось на клиенте: отображение суточной квоты (по серверному
 * dayLeft), цена реплики для подписи и тарифные константы для UI.
 * Все списания, начисления и проверки лимитов делает сервер.
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import {
  PLANS,
  chatPriceFor,
  dailyChatKopecks,
  dailyChatQuota,
  type PlanId,
} from '@/constants/economy';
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

export interface ChatQuota {
  /** Сколько бесплатного Y чата доступно прямо сейчас. */
  freeLeft: number;
  /** Вся суточная квота тарифа. */
  freeTotal: number;
  /** Осталось от сегодняшней квоты (завтра не переносится). */
  dayLeft: number;
  /** Суточная квота тарифа. */
  dayTotal: number;
  /** Сколько Y квоты уже потрачено сегодня. */
  dayUsed: number;
  /** День токенного бюджета (ISO). */
  costDay: string;
  /** Дневной бюджет себестоимости в копейках. */
  costTotal: number;
  /** Потрачено копеек себестоимости сегодня. */
  costUsed: number;
  /** Остаток токенного бюджета в копейках. */
  costLeft: number;
  /** Алиасы старого кода: теперь это суточные значения. */
  weekLeft: number;
  weekTotal: number;
  weekUnlocked: number;
  /** Купленный/легаси Y чата: не сгорает. */
  balance: number;
  /** Всё доступное на чат: остаток квоты + купленное. */
  total: number;
  /** Старые купленные сообщения (не сгорают; 1 единица = 1 реплика). */
  paid: number;
  /** Базовая цена реплики сверх бюджета (для подписи). */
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
  /** Сколько Y чата даст сегодняшний подарок (1 / 2 / 3). */
  nextChatY: number;
  /** Сколько Y чата даёт подарок на этом тарифе. */
  dailyChatY: number;
  /** Дневной бюджет себестоимости в копейках — для подписи «≈N сообщений». */
  dailyChatKopecks: number;
  /** Бесплатная картинка дня ещё не потрачена. */
  imageReady: boolean;
  /** Бесплатная картинка дня уже потрачена. */
  imageUsed: boolean;
  /** Потолок заработанных Y не даёт начислить всю дневную порцию. */
  yStalled: boolean;
  /** Оставлено для совместимости: квота чата больше не «открывается». */
  chatStalled: boolean;
  /** Подарок за сегодня уже забран. */
  claimedToday: boolean;
  /** День стрика: сколько дней подряд забирали подарок. */
  streak: number;
}

interface YumeContextValue {
  /** Y генерации. */
  balance: number;
  /** Купленный Y чата. */
  chatBalance: number;
  claim: ClaimState;
  /** Активный тариф (подписка). Хранится на сервере. */
  plan: PlanId;
  /** Суточная квота чата и цена сверх неё. */
  chat: ChatQuota;
  /** Сменить тариф. Только админ (пароль из админ-сессии). */
  setPlan: (next: PlanId) => Promise<boolean>;
  /** Забрать дневную награду. true — начислено. */
  claimBonus: () => Promise<boolean>;
  /** Welcome теперь выдаёт сервер при первом снимке; метод оставлен совместимо. */
  welcomeIfNewUser: () => Promise<boolean>;
  /** Сброс кошелька устройства. Только админ. */
  resetBalance: () => Promise<void>;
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

/** Деньги с копейками: не режем дробную часть, как у целых Y. */
function money(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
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
 * Сколько Y недельного бюджета чата открыто к этому моменту.
 * Оставлено для UI/документации; сервер считает то же самое в SQL.
 */
/**
 * Оставлено для старых импортов: недельного «открытия» больше нет.
 * Возвращаем всю суточную квоту — она доступна с 00:00.
 */
export function weekAllowance(total: number): number {
  return Number.isFinite(total) && total > 0 ? Math.floor(total) : 0;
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
  // вместе с ответом: обновляем баланс и Y-бюджет без отдельного запроса.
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
    const dayTotal = nonNeg(snapshot?.chat?.dayTotal) || dailyChatQuota(plan);
    const dayUsed = nonNeg(snapshot?.chat?.dayUsed);
    const dayLeft = snapshot?.chat?.dayLeft != null
      ? nonNeg(snapshot.chat.dayLeft)
      : Math.max(0, dayTotal - dayUsed);
    const costTotal = nonNeg(snapshot?.chat?.costTotal) || dailyChatKopecks(plan);
    const costUsed = nonNeg(snapshot?.chat?.costUsed);
    const costLeft = snapshot?.chat?.costLeft != null
      ? nonNeg(snapshot.chat.costLeft)
      : Math.max(0, costTotal - costUsed);
    const paid = nonNeg(snapshot?.chat?.paid);
    const earnedY = nonNeg(snapshot?.earned);
    const earnedYCap = PLANS[plan]?.earnedYCap ?? 0;
    const balance = nonNeg(snapshot?.balance);
    const chatBalance = money(snapshot?.chatBalance ?? snapshot?.chat?.balance);
    return {
      freeLeft: dayLeft,
      freeTotal: dayTotal,
      dayLeft,
      dayTotal,
      dayUsed,
      costDay: snapshot?.chat?.costDay ?? '',
      costTotal,
      costUsed,
      costLeft,
      weekLeft: dayLeft,
      weekTotal: dayTotal,
      weekUnlocked: dayTotal,
      balance: chatBalance,
      // Копейки токенного бюджета; купленный Y чата показывается отдельно.
      total: costLeft,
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
    // Новый снимок отдаёт Y-бюджет в nextChatY/dailyChatY. Старые алиасы
    // nextMessages/dailyMessages оставлены сервером на один релиз.
    const dailyChatY = nonNeg(
      c?.dailyChatY ?? dailyChatQuota(plan),
    );
    const dailyChatBudget = nonNeg(
      c?.dailyChatKopecks ?? dailyChatKopecks(plan),
    );
    return {
      ready: Boolean(c?.ready),
      daysLeft: nonNeg(c?.daysLeft),
      nextY: nonNeg(c?.nextY),
      dailyY: nonNeg(c?.dailyY),
      nextChatY: nonNeg(c?.nextChatY ?? c?.nextMessages),
      dailyChatY,
      dailyChatKopecks: dailyChatBudget,
      imageReady: Boolean(c?.imageReady),
      imageUsed: Boolean(c?.imageUsed),
      yStalled: Boolean(c?.yStalled),
      chatStalled: Boolean(c?.chatStalled ?? c?.msgStalled),
      claimedToday: Boolean(c?.claimedToday),
      streak: Math.max(1, nonNeg(c?.streak)),
    };
  }, [plan, snapshot]);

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
      chatBalance: chat.balance,
      claim,
      plan,
      setPlan,
      chat,
      claimBonus,
      welcomeIfNewUser,
      resetBalance,
      history,
      refresh,
    }),
    [
      snapshot,
      claim,
      plan,
      setPlan,
      chat,
      claimBonus,
      welcomeIfNewUser,
      resetBalance,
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
