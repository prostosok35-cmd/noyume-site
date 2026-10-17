/**
 * Баланс Yume-токенов — единственная валюта сайта (спека 7.2, ТЗ Т-1).
 * Хранится в localStorage; welcome-бонус 250 Y разово, ежедневно +20 Y
 * (не «сто запросов в день», а одна валюта).
 * Траты только через spend() — UI никогда не пишет balance напрямую.
 */

import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { YUME_ECONOMY } from '@/constants/modelCatalog';

const LS_BALANCE = 'yume:balance';
const LS_WELCOME = 'yume:welcome-given';
const LS_LAST_BONUS = 'yume:last-bonus-day';

export interface SpendRecord {
  amount: number; // списано, положительное число Y
  reason: string;
  at: string; // ISO
}

interface YumeContextValue {
  balance: number;
  /** Списать. false — если не хватает (НЕ бросает). */
  spend: (amount: number, reason: string) => boolean;
  /** Начислить дневной бонус, если сегодня ещё не начисляли. true — если начислено. */
  addDailyBonus: () => boolean;
  /** Разовый welcome-бонус новому пользователю. true — если начислено. */
  welcomeIfNewUser: () => boolean;
  /** Обнулить баланс (только из Настроек, с inline-подтверждением). */
  resetBalance: () => void;
  /** Вернуть токены (сбой запроса после списания). Причина попадает в историю. */
  refund: (amount: number, reason: string) => void;
  /** История трат сессии (персист истории не входит в ТЗ Т-1). */
  history: readonly SpendRecord[];
}

const YumeContext = createContext<YumeContextValue | null>(null);

function todayKey(): string {
  // локальная дата пользователя: один бонус за календарный день
  const d = new Date();
  const mm = `${d.getMonth() + 1}`.padStart(2, '0');
  const dd = `${d.getDate()}`.padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

function readBalance(): number {
  const raw = window.localStorage.getItem(LS_BALANCE);
  const n = raw === null ? NaN : Number(raw);
  // повреждённое значение не крашит сайт — старт с 0, следующая запись исправит
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
}

export function YumeProvider({ children }: { children: ReactNode }) {
  const [balance, setBalance] = useState(() => {
    let b = readBalance();
    let changed = false;
    if (window.localStorage.getItem(LS_WELCOME) !== '1') {
      window.localStorage.setItem(LS_WELCOME, '1');
      b += YUME_ECONOMY.welcomeBonusY;
      changed = true;
    }
    if (window.localStorage.getItem(LS_LAST_BONUS) !== todayKey()) {
      window.localStorage.setItem(LS_LAST_BONUS, todayKey());
      b += YUME_ECONOMY.dailyBonusY;
      changed = true;
    }
    if (changed) window.localStorage.setItem(LS_BALANCE, String(b));
    return b;
  });
  const [history, setHistory] = useState<readonly SpendRecord[]>([]);

  // ref держит актуальный баланс между обработчиками без пересоздания spend
  const balanceRef = useRef(balance);
  balanceRef.current = balance;

  const persist = useCallback((next: number) => {
    const safe = Math.max(0, Math.floor(next));
    window.localStorage.setItem(LS_BALANCE, String(safe));
    setBalance(safe);
    balanceRef.current = safe;
  }, []);

  const addDailyBonus = useCallback((): boolean => {
    const today = todayKey();
    if (window.localStorage.getItem(LS_LAST_BONUS) === today) return false;
    window.localStorage.setItem(LS_LAST_BONUS, today);
    persist(balanceRef.current + YUME_ECONOMY.dailyBonusY);
    return true;
  }, [persist]);

  const welcomeIfNewUser = useCallback((): boolean => {
    if (window.localStorage.getItem(LS_WELCOME) === '1') return false;
    window.localStorage.setItem(LS_WELCOME, '1');
    persist(balanceRef.current + YUME_ECONOMY.welcomeBonusY);
    return true;
  }, [persist]);

  const resetBalance = useCallback((): void => {
    persist(0);
    setHistory([]);
  }, [persist]);

  const spend = useCallback(
    (amount: number, reason: string): boolean => {
      if (!Number.isFinite(amount) || amount <= 0) return false;
      const cost = Math.floor(amount);
      if (balanceRef.current < cost) return false;
      setHistory((h) => [{ amount: cost, reason, at: new Date().toISOString() }, ...h]);
      persist(balanceRef.current - cost);
      return true;
    },
    [persist],
  );

  const refund = useCallback(
    (amount: number, reason: string): void => {
      if (!Number.isFinite(amount) || amount <= 0) return;
      const back = Math.floor(amount);
      setHistory((h) => [{ amount: -back, reason: `возврат: ${reason}`, at: new Date().toISOString() }, ...h]);
      persist(balanceRef.current + back);
    },
    [persist],
  );

  const value = useMemo(
    () => ({ balance, spend, addDailyBonus, welcomeIfNewUser, resetBalance, refund, history }),
    [balance, spend, addDailyBonus, welcomeIfNewUser, resetBalance, refund, history],
  );

  return <YumeContext.Provider value={value}>{children}</YumeContext.Provider>;
}

export function useYume(): YumeContextValue {
  const ctx = useContext(YumeContext);
  if (!ctx) throw new Error('useYume must be used within YumeProvider');
  return ctx;
}
