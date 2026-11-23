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
 * Что осталось на клиенте: отображение запаса Y чата, цена реплики для
 * подписи и тарифные константы для UI. Суточного лимита чата нет: сервер
 * списывает реплику из накопленного запаса. Бесплатный бонус — 1 Y в день
 * для всех; он копится до потолка тарифа (7/15/25 Y) и сгорает в начале
 * месяца. Подписка добавляет автоматическую квоту: Yume +2, Pro +6.
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import {
  chatGiftY,
  chatPriceFor,
  dailyChatAllowanceY,
  giftChatCapY,
  subscriptionChatY,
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
  /** Оставлено для совместимости: дневной квоты больше нет. */
  freeLeft: number;
  /** Оставлено для совместимости: дневной квоты больше нет. */
  freeTotal: number;
  /** Оставлено для совместимости: дневной квоты больше нет. */
  dayLeft: number;
  /** Оставлено для совместимости: дневной квоты больше нет. */
  dayTotal: number;
  /** Оставлено для совместимости: дневной квоты больше нет. */
  dayUsed: number;
  /** День последнего списания (ISO). */
  costDay: string;
  /** Оставлено для совместимости: дневного бюджета больше нет. */
  costTotal: number;
  /** Оставлено для совместимости: дневного бюджета больше нет. */
  costUsed: number;
  /** Оставлено для совместимости: дневного бюджета больше нет. */
  costLeft: number;
  /** Алиасы старого кода. */
  weekLeft: number;
  weekTotal: number;
  weekUnlocked: number;
  /** Общий запас Y чата; бесплатный подарок внутри сгорает в начале месяца. */
  balance: number;
  /** Всё доступное на чат: весь запас. */
  total: number;
  /** Бесплатный подарок в запасе, Y. */
  giftY: number;
  /** Потолок подарка на тарифе (7/15/25 Y). */
  giftCapY: number;
  /** Сколько ещё можно накопить подарком. */
  giftRoomY: number;
  /** Когда сгорит остаток подарка (начало следующего месяца). */
  giftResetAt: string;
  /** Купленный Y, welcome и квота подписки — не сгорают. */
  paidY: number;
  /** Автоматическая квота подписки на сегодня (0/2/6 Y). */
  subscriptionDailyY: number;
  /** Бесплатный бонус + квота подписки на сегодня (1/3/7 Y). */
  dailyTotalY: number;
  /** Старые купленные сообщения (не сгорают; 1 единица = 1 реплика). */
  paid: number;
  /** Базовая цена реплики сверх бюджета (для подписи). */
  costY: number;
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
  /** Сколько Y чата даст сегодняшний бесплатный бонус (1 Y). */
  nextChatY: number;
  /** Бесплатный бонус Y чата в день — 1 Y на всех тарифах. */
  dailyChatY: number;
  /** Автоматическая квота подписки на сегодня (0/2/6 Y). */
  subscriptionChatY: number;
  /** Бесплатный бонус + квота подписки на сегодня (1/3/7 Y). */
  dailyTotalY: number;
  /** Потолок подарка на тарифе (7/15/25 Y). */
  giftCapY: number;
  /** Сколько ещё можно накопить подарком. */
  giftRoomY: number;
  /** Когда сгорит остаток подарка (начало следующего месяца). */
  giftResetAt: string;
  /** Оставлено для совместимости: дневного бюджета больше нет. */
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
  /** Общий запас Y чата: подарок, паки и квота подписки. */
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
    const paid = nonNeg(snapshot?.chat?.paid);
    const chatBalance = money(snapshot?.chatBalance ?? snapshot?.chat?.balance);
    const giftY = money(snapshot?.chat?.giftY);
    const giftCapY = nonNeg(snapshot?.chat?.giftCapY) || giftChatCapY(plan);
    const giftRoomY =
      snapshot?.chat?.giftRoomY !== undefined
        ? nonNeg(snapshot.chat.giftRoomY)
        : Math.max(0, giftCapY - giftY);
    // Дневного бюджета больше нет: весь доступный объём — накопленный запас.
    return {
      freeLeft: 0,
      freeTotal: 0,
      dayLeft: 0,
      dayTotal: 0,
      dayUsed: 0,
      costDay: snapshot?.chat?.costDay ?? '',
      costTotal: 0,
      costUsed: 0,
      costLeft: 0,
      weekLeft: 0,
      weekTotal: 0,
      weekUnlocked: 0,
      balance: chatBalance,
      total: chatBalance,
      giftY,
      giftCapY,
      giftRoomY,
      giftResetAt: snapshot?.chat?.giftResetAt ?? '',
      paidY: money(snapshot?.chat?.paidY),
      subscriptionDailyY:
        nonNeg(snapshot?.chat?.subscriptionDailyY) || subscriptionChatY(plan),
      dailyTotalY:
        nonNeg(snapshot?.chat?.dailyTotalY) || dailyChatAllowanceY(plan),
      paid,
      costY: chatPriceFor(plan),
    };
  }, [plan, snapshot]);

  const claim = useMemo<ClaimState>(() => {
    const c = snapshot?.claim;
    // Новый снимок отдаёт Y-бюджет в nextChatY/dailyChatY. Старые алиасы
    // nextMessages/dailyMessages оставлены сервером на один релиз.
    const dailyChatY = nonNeg(c?.dailyChatY) || chatGiftY(plan);
    const dailyTotalY =
      nonNeg(c?.dailyTotalY) || dailyChatAllowanceY(plan);
    const nextChatY = c?.nextChatY ?? c?.nextMessages;
    const giftCapY = nonNeg(c?.giftCapY) || giftChatCapY(plan);
    const giftRoomY =
      c?.giftRoomY !== undefined
        ? nonNeg(c.giftRoomY)
        : Math.max(0, giftCapY - money(snapshot?.chat?.giftY));
    const dailyChatBudget = 0;
    return {
      ready: Boolean(c?.ready),
      daysLeft: nonNeg(c?.daysLeft),
      nextY: nonNeg(c?.nextY),
      dailyY: nonNeg(c?.dailyY),
      nextChatY: nextChatY === undefined ? chatGiftY(plan) : nonNeg(nextChatY),
      dailyChatY,
      subscriptionChatY:
        nonNeg(c?.subscriptionChatY) || subscriptionChatY(plan),
      dailyTotalY,
      giftCapY,
      giftRoomY,
      giftResetAt: c?.giftResetAt ?? '',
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
