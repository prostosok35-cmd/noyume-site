/**
 * Adult-режим 18+ (спека 5.6, ТЗ Т-2): по умолчанию сайт «чистый» —
 * adult-модели и 18+-контент скрыты. Включение — осознанное действие
 * с подтверждением возраста. Сохраняется в localStorage, F5 не сбрасывает.
 */

import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { walletAction } from '@/services/wallet';

const LS_ADULT = 'yume:adult-mode';
const LS_GATE = 'yume:age-gate';

interface AdultModeContextValue {
  /** true — 18+ контент и adult-модели разрешены к показу. */
  adult: boolean;
  /** Включить. accepted=false (галка не поставлена) НЕ включает — отказа нет, просто false. */
  enable: (accepted: boolean) => void;
  /** Выключить мгновенно, без модала. */
  disable: () => void;
}

const AdultModeContext = createContext<AdultModeContextValue | null>(null);

function readStored(): boolean {
  return window.localStorage.getItem(LS_ADULT) === 'on';
}

export function AdultModeProvider({ children }: { children: ReactNode }) {
  const [adult, setAdult] = useState<boolean>(readStored);

  const enable = useCallback((accepted: boolean): void => {
    if (!accepted) return; // без галки нет прав — модал не закрывается как «включено»
    window.localStorage.setItem(LS_ADULT, 'on');
    // Гейт первого входа хранит выбор «меньше 18» и иначе гасит режим 18+
    // сразу после включения. Явное подтверждение возраста перезаписывает выбор.
    window.localStorage.setItem(LS_GATE, 'adult');
    setAdult(true);
    // Серверный флаг: ai-proxy проверяет его перед adult-моделями.
    // Локальный переключатель сам по себе больше ничего не открывает.
    void walletAction('adult-set', { adult: true }).catch(() => {});
  }, []);

  const disable = useCallback((): void => {
    window.localStorage.removeItem(LS_ADULT);
    window.localStorage.setItem(LS_GATE, 'minor');
    setAdult(false);
    void walletAction('adult-set', { adult: false }).catch(() => {});
  }, []);

  const value = useMemo(() => ({ adult, enable, disable }), [adult, enable, disable]);

  return <AdultModeContext.Provider value={value}>{children}</AdultModeContext.Provider>;
}

export function useAdultMode(): AdultModeContextValue {
  const ctx = useContext(AdultModeContext);
  if (!ctx) throw new Error('useAdultMode must be used within AdultModeProvider');
  return ctx;
}
