/**
 * Баланс Yume-токенов — единственная валюта сайта (спека 7.2, ТЗ Т-1).
 * Хранится в localStorage; welcome-бонус разово.
 *
 * Шкала v2 (окт 2026): 1 Y = $0.04, ценность поднята в 20 раз — цены и
 * награды стали короткими числами. Старый баланс пересчитывается один раз
 * (LS_BALANCE / 20), чтобы у пользователей не «сгорело» накопленное.
 *
 * Награда — НЕДЕЛЬНЫЙ пакет, но забирается он ПО ДНЯМ: каждый день человек
 * получает дневную долю weeklyY (см. dailyRewardY) — это повод заходить
 * каждый день, а не раз в неделю. Квота сообщений (weeklyMessages) тоже не
 * падает всей суммой в понедельник, а открывается порциями по дням
 * (см. weekAllowance): в первый день доступна 1/7 квоты, к воскресенью — вся.
 * Нерастраченные сообщения копятся до конца недели и сгорают в понедельник
 * 00:00, Y копятся.
 *
 * У Y два происхождения: заработанные (welcome + недельный пакет) и
 * купленные. Заработанные копятся до `earnedYCap` тарифа: выше — начисление
 * ждёт, но накопленное не сжигается (мультиаккаунт не накопит больше потолка,
 * а человек, заплативший за тариф выше, ничего не теряет при понижении).
 * Купленные не ограничены и не сгорают. Тратится сначала заработанное.
 *
 * Заработанное растёт ТОЛЬКО от welcome и недельного пакета: покупка пака и
 * возвраты за сбой идут в купленную часть. Иначе покупка двигала бы потолок
 * (человек купил 100 Y — и бесплатные перестали бы начисляться).
 *
 * Траты только через spend() — UI никогда не пишет balance напрямую.
 */

import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  PLANS,
  WELCOME_BONUS_Y,
  Y_MONEY,
  CHAT_MESSAGE_COST_Y,
  chatPriceFor,
  dailyGrantFor,
  dailyRewardY,
  priceFor,
  type PlanId,
} from '@/constants/economy';

const LS_BALANCE = 'yume:balance';
const LS_EARNED = 'yume:earned'; // заработанные Y внутри баланса
const LS_WELCOME = 'yume:welcome-given';
const LS_LAST_CLAIM = 'yume:last-claim-day'; // дата последнего забора (YYYY-MM-DD)
const LS_SCALE = 'yume:scale'; // версия шкалы Y (миграция баланса)
const LS_PLAN = 'yume:plan'; // активный тариф
const LS_CHAT = 'yume:chat-quota'; // { week, used, paid } — недельная квота чата

/**
 * Награду забирают раз в день: сумма за неделю та же (weeklyY), но делится
 * на дневные порции — так пакет работает как удержание, а не как одно
 * нажатие в неделю.
 */
export const CLAIM_INTERVAL_DAYS = 1;

/** Результат «купить сообщение»: либо бесплатно/списано, либо не хватает Y. */
export type ChatSpendResult =
  /** units — сколько единиц списано (0 — заплатили Y); from* — откуда именно. */
  | {
      ok: true;
      costY: number;
      units: number;
      fromWeek?: number;
      fromPaid?: number;
    }
  | { ok: false; need: number };

export interface ChatQuota {
  /** Сколько единиц доступно прямо сейчас (неделя + купленное). */
  freeLeft: number;
  /** Всего доступно единиц без покупки: недельная квота + купленное. */
  freeTotal: number;
  /** Осталось от недельной квоты (сгорает в понедельник). */
  weekLeft: number;
  /** Недельная квота тарифа. */
  weekTotal: number;
  /** Сколько из недельной квоты уже открыто по дням (остальное — в следующие дни). */
  weekUnlocked: number;
  /** Купленные единицы (не сгорают и не имеют потолка). */
  paid: number;
  /** Цена сообщения сверх бесплатного (с учётом скидки тарифа). */
  costY: number;
  /** Заработанные Y (часть баланса). */
  earnedY: number;
  /** Купленные Y (часть баланса): в потолок не входят и не сгорают. */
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
  /** Активный тариф (подписка). */
  plan: PlanId;
  /** Недельная квота чата и цена сверх неё. */
  chat: ChatQuota;
  /**
   * Списать сообщение: сначала недельная квота, потом купленный запас
   * (он не сгорает), и только затем Y по цене выбранной модели.
   */
  spendChat: (baseY?: number, costUsd?: number | null) => ChatSpendResult;
  /** Вернуть Y или единицы за неудачное сообщение — в тот же кошелёк. */
  refundChat: (spend: {
    costY: number;
    fromWeek?: number;
    fromPaid?: number;
  }) => void;
  /** Купить пакет сообщений: кладёт единицы в купленный запас. */
  buyChatMessages: (messages: number, costY: number) => ChatSpendResult;
  /** Сменить тариф. Пока оплата не подключена — демо-активация. */
  setPlan: (next: PlanId) => void;
  /** Списать. false — если не хватает (НЕ бросает). */
  spend: (amount: number, reason: string) => boolean;
  /** Забрать недельный пакет, если окно открыто. true — начислено. */
  claimBonus: () => boolean;
  /** Разовый welcome-бонус новому пользователю. true — если начислено. */
  welcomeIfNewUser: () => boolean;
  /** Купить Y: пополняет купленную часть, потолок бесплатных не трогает. */
  purchaseY: (amount: number, reason: string) => boolean;
  /** Обнулить баланс (только из Настроек, с inline-подтверждением). */
  resetBalance: () => void;
  /** Вернуть токены (сбой запроса после списания). Причина попадает в историю. */
  refund: (amount: number, reason: string) => void;
  /** История трат сессии (персист истории не входит в ТЗ Т-1). */
  history: readonly SpendRecord[];
}

export interface SpendRecord {
  amount: number; // списано, положительное число Y
  reason: string;
  at: string; // ISO
}

interface Wallet {
  balance: number;
  /** Сколько из баланса заработано (остальное — куплено). */
  earned: number;
}

const YumeContext = createContext<YumeContextValue | null>(null);

function dateKey(d: Date): string {
  const mm = `${d.getMonth() + 1}`.padStart(2, '0');
  const dd = `${d.getDate()}`.padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

/** Понедельник текущей недели — ключ недельной квоты и граница сгорания. */
function weekKey(d: Date): string {
  const sinceMonday = (d.getDay() + 6) % 7; // 0 = понедельник
  return dateKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - sinceMonday));
}

/**
 * Сколько единиц недельной квоты открыто к этому моменту.
 *
 * Квота выдаётся не всей суммой сразу, а по дням: в понедельник доступна 1/7,
 * к воскресенью — вся. Считаем накопительно (total * (день + 1) / 7), поэтому
 * нерастраченное не пропадает, а ждёт в том же недельном кармане до
 * понедельника. Округление раздаёт остаток: 30 сообщений — это 4, 9, 13, 17,
 * 21, 26, 30 к концу недели.
 */
export function weekAllowance(total: number, at: Date = new Date()): number {
  if (!Number.isFinite(total) || total <= 0) return 0;
  const sinceMonday = (at.getDay() + 6) % 7; // 0 = понедельник
  return Math.min(total, Math.round((total * (sinceMonday + 1)) / 7));
}

/** Сколько полных дней прошло между сохранённой датой и сегодня. */
function daysSince(stored: string | null): number {
  if (!stored) return Infinity;
  const [y, m, d] = stored.split('-').map(Number);
  if (!y || !m || !d) return Infinity;
  const then = new Date(y, m - 1, d);
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.floor((start.getTime() - then.getTime()) / 86_400_000);
}

function readBalance(): number {
  const raw = window.localStorage.getItem(LS_BALANCE);
  const n = raw === null ? NaN : Number(raw);
  // повреждённое значение не крашит сайт — старт с 0, следующая запись исправит
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
}

/**
 * Заработанная часть баланса. У старых пользователей ключа нет — считаем
 * заработанным весь баланс: он и был получен за заходы, а не за деньги.
 */
function readEarned(balance: number): number {
  const raw = window.localStorage.getItem(LS_EARNED);
  const n = raw === null ? NaN : Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.min(Math.floor(n), balance) : balance;
}

/**
 * Пересчёт баланса при смене шкалы: старые Y делились на 20, чтобы
 * покупательная способность сохранилась. Флаг версии не даёт пересчитать
 * баланс дважды.
 */
function migrateBalanceScale(balance: number): number {
  if (window.localStorage.getItem(LS_SCALE) === Y_MONEY.version) return balance;
  const converted = Math.floor(balance / Y_MONEY.legacyDivisor);
  window.localStorage.setItem(LS_SCALE, Y_MONEY.version);
  window.localStorage.setItem(LS_BALANCE, String(converted));
  return converted;
}

function readPlan(): PlanId {
  const raw = window.localStorage.getItem(LS_PLAN);
  return raw === 'yume' || raw === 'pro' ? raw : 'free';
}

/**
 * Состояние чата:
 *
 *   used — сколько недельной квоты уже потрачено (обнуляется в понедельник);
 *   paid — купленные единицы (переживают неделю и не имеют потолка:
 *          человек заплатил, товар не может сгореть).
 *
 * Тратится в порядке: недельная квота → купленные.
 */
interface ChatState {
  used: number;
  paid: number;
}

const CHAT_EMPTY: ChatState = { used: 0, paid: 0 };

function nonNeg(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function readChatState(): ChatState {
  try {
    const raw = window.localStorage.getItem(LS_CHAT);
    if (!raw) return CHAT_EMPTY;
    const parsed = JSON.parse(raw) as {
      week?: string;
      used?: number;
      paid?: number;
      gift?: number; // старый формат: подарочные единицы
      bonus?: number; // старый формат: единицы «на сегодня»
    };
    const used = parsed.week === weekKey(new Date()) ? nonNeg(parsed.used) : 0;
    // Старые подарочные превращаем в купленные, а не теряем: люди их уже
    // заработали, и сгорать они не должны.
    const paid = nonNeg(parsed.paid) + nonNeg(parsed.gift) + nonNeg(parsed.bonus);
    return { used, paid };
  } catch {
    return CHAT_EMPTY;
  }
}

function writeChatState(next: Partial<ChatState>): void {
  const current = readChatState();
  window.localStorage.setItem(
    LS_CHAT,
    JSON.stringify({
      week: weekKey(new Date()),
      used: Math.max(0, Math.floor(next.used ?? current.used)),
      paid: Math.max(0, Math.floor(next.paid ?? current.paid)),
    }),
  );
}

export function YumeProvider({ children }: { children: ReactNode }) {
  const [wallet, setWallet] = useState<Wallet>(() => {
    let balance = migrateBalanceScale(readBalance());
    const earned = readEarned(balance);
    if (window.localStorage.getItem(LS_WELCOME) !== '1') {
      window.localStorage.setItem(LS_WELCOME, '1');
      // Welcome — разовый подарок за регистрацию, а не «пакет недели»:
      // он не занимает место в потолке, иначе первый забор был бы обрезан
      // наполовину и обещание «+10 Y в неделю» ломалось бы сразу.
      balance += WELCOME_BONUS_Y;
      window.localStorage.setItem(LS_BALANCE, String(balance));
      window.localStorage.setItem(LS_EARNED, String(earned));
    }
    return { balance, earned };
  });
  const [plan, setPlanState] = useState<PlanId>(() => readPlan());
  const [chatState, setChatState] = useState<ChatState>(() => readChatState());
  const [claimTick, setClaimTick] = useState(0); // пересчитать claim после забора
  const [history, setHistory] = useState<readonly SpendRecord[]>([]);

  const walletRef = useRef(wallet);
  walletRef.current = wallet;

  /** Единая запись кошелька: localStorage + состояние. */
  const applyWallet = useCallback((next: Wallet) => {
    const balance = Math.max(0, Math.floor(next.balance));
    const earned = Math.min(balance, Math.max(0, Math.floor(next.earned)));
    window.localStorage.setItem(LS_BALANCE, String(balance));
    window.localStorage.setItem(LS_EARNED, String(earned));
    walletRef.current = { balance, earned };
    setWallet({ balance, earned });
  }, []);

  /** Списание: сначала уходят заработанные Y, потом купленные. */
  const debit = useCallback(
    (cost: number) => {
      const { balance, earned } = walletRef.current;
      applyWallet({ balance: balance - cost, earned: Math.max(0, earned - cost) });
    },
    [applyWallet],
  );

  /** Начисление: earnedToo — пополняет и заработанную часть (не выше баланса). */
  const credit = useCallback(
    (amount: number, earnedToo: boolean) => {
      if (!Number.isFinite(amount) || amount <= 0) return;
      const { balance, earned } = walletRef.current;
      applyWallet({ balance: balance + amount, earned: earnedToo ? earned + amount : earned });
    },
    [applyWallet],
  );

  const setPlan = useCallback((next: PlanId) => {
    window.localStorage.setItem(LS_PLAN, next);
    setPlanState(next);
    setClaimTick((x) => x + 1); // потолок и размер пакета зависят от тарифа
  }, []);

  /** Единая запись состояния чата: localStorage + состояние реакта. */
  const applyChat = useCallback((next: Partial<ChatState>) => {
    writeChatState(next);
    setChatState(readChatState());
  }, []);

  /**
   * Что показывает чат: недельная квота (сгорает в понедельник), купленный
   * запас (не сгорает) и потолок заработанных Y. Единицы одни для студии
   * и чатов персонажей — оба берут их отсюда.
   */
  const chat = useMemo<ChatQuota>(() => {
    const weekTotal = PLANS[plan]?.weeklyMessages ?? 0;
    const weekUnlocked = weekAllowance(weekTotal);
    const weekLeft = Math.max(0, weekUnlocked - chatState.used);
    const earnedYCap = PLANS[plan]?.earnedYCap ?? 0;
    return {
      freeLeft: weekLeft + chatState.paid,
      freeTotal: weekTotal + chatState.paid,
      weekLeft,
      weekTotal,
      weekUnlocked,
      paid: chatState.paid,
      costY: chatPriceFor(plan),
      earnedY: wallet.earned,
      boughtY: Math.max(0, wallet.balance - wallet.earned),
      earnedYCap,
      yStalled: wallet.earned >= earnedYCap,
    };
  }, [plan, chatState, wallet]);

  /**
   * Сообщение чата: сначала недельная квота, потом купленный запас, и только
   * затем Y. Единицы одни для студии и персонажей.
   *
   * Флагман занимает столько единиц, сколько стоит в Y (2 = две реплики),
   * иначе квота не различает 6 и 26 копеек себестоимости.
   */
  const spendChat = useCallback(
    (baseY: number = CHAT_MESSAGE_COST_Y, costUsd?: number | null): ChatSpendResult => {
      const state = readChatState();
      const planNow = readPlan();
      const weekTotal = PLANS[planNow]?.weeklyMessages ?? 0;
      // Единица квоты — одно сообщение любой текстовой модели: и в студии,
      // и в чате с персонажем. Дорогая модель отличается ценой сверх квоты,
      // а не тем, что съедает две бесплатные реплики.
      const units = 1;
      // Только открытая к сегодняшнему дню часть недельной квоты.
      const weekLeft = Math.max(0, weekAllowance(weekTotal) - state.used);

      if (weekLeft + state.paid >= units) {
        const fromWeek = Math.min(units, weekLeft);
        const fromPaid = units - fromWeek;
        applyChat({ used: state.used + fromWeek, paid: state.paid - fromPaid });
        return { ok: true, costY: 0, units, fromWeek, fromPaid };
      }

      const cost = priceFor(baseY, planNow, costUsd);
      if (walletRef.current.balance < cost) {
        return { ok: false, need: cost - walletRef.current.balance };
      }
      setHistory((h) => [
        { amount: cost, reason: 'чат: сверх квоты', at: new Date().toISOString() },
        ...h,
      ]);
      debit(cost);
      return { ok: true, costY: cost, units: 0 };
    },
    [applyChat, debit],
  );

  /**
   * Возврат за неудачное сообщение: Y — на баланс, единицы — обратно в тот же
   * кошелёк, из которого списались (иначе сбой провайдера съедал бы платное).
   */
  const refundChat = useCallback(
    (spend: { costY: number; fromWeek?: number; fromPaid?: number }): void => {
      if (spend.costY > 0) {
        setHistory((h) => [
          { amount: -spend.costY, reason: 'возврат: чат', at: new Date().toISOString() },
          ...h,
        ]);
        // Возврат — в купленную часть: он не должен раздувать бесплатный
        // запас и сдвигать потолок накопления.
        credit(spend.costY, false);
        return;
      }
      const state = readChatState();
      applyChat({
        used: Math.max(0, state.used - (spend.fromWeek ?? 0)),
        paid: state.paid + (spend.fromPaid ?? 0),
      });
    },
    [applyChat, credit],
  );

  /**
   * Покупка сообщений: списывает Y и кладёт единицы в КУПЛЕННЫЙ запас —
   * он не сгорает в понедельник и не имеет потолка. Цену считает вызывающий.
   */
  const buyChatMessages = useCallback(
    (messages: number, costY: number): ChatSpendResult => {
      const add = Math.floor(messages);
      const cost = Math.floor(costY);
      if (!Number.isFinite(add) || add <= 0 || cost < 0) return { ok: false, need: 0 };
      if (walletRef.current.balance < cost) {
        return { ok: false, need: cost - walletRef.current.balance };
      }
      const state = readChatState();
      applyChat({ paid: state.paid + add });
      if (cost > 0) {
        setHistory((h) => [
          { amount: cost, reason: `чат: +${add} сообщений в запас`, at: new Date().toISOString() },
          ...h,
        ]);
        debit(cost);
      }
      return { ok: true, costY: cost, units: 0, fromPaid: 0 };
    },
    [applyChat, debit],
  );

  const claim = useMemo<ClaimState>(() => {
    void claimTick;
    const today = new Date();
    const last = window.localStorage.getItem(LS_LAST_CLAIM);
    const elapsed = daysSince(last);
    const daysLeft = Math.max(0, CLAIM_INTERVAL_DAYS - elapsed);
    const p = PLANS[plan] ?? PLANS.free;
    const dayIndex = (today.getDay() + 6) % 7; // 0 = понедельник
    return {
      ready: last !== dateKey(today) && daysLeft === 0,
      daysLeft,
      nextY: dailyGrantFor(plan, wallet.earned, dayIndex),
      dailyY: dailyRewardY(plan, dayIndex),
      nextMessages: p.weeklyMessages,
      yStalled: wallet.earned >= p.earnedYCap,
    };
  }, [claimTick, plan, wallet]);

  const claimBonus = useCallback((): boolean => {
    const now = new Date();
    if (window.localStorage.getItem(LS_LAST_CLAIM) === dateKey(now)) return false;
    if (daysSince(window.localStorage.getItem(LS_LAST_CLAIM)) < CLAIM_INTERVAL_DAYS) return false;

    const activePlan = readPlan();
    const dayIndex = (now.getDay() + 6) % 7; // 0 = понедельник
    // Потолок мягкий: начисляем сколько влезает, остальное ждёт. Уже
    // накопленное сверх потолка не срезается — человек за это платил.
    const grant = dailyGrantFor(activePlan, walletRef.current.earned, dayIndex);
    // Потолок: если влезает ноль, день не прожигаем — человек потратит
    // Y и заберёт порцию позже (в следующие дни она тоже доступна).
    if (grant <= 0) return false;
    window.localStorage.setItem(LS_LAST_CLAIM, dateKey(now));
    credit(grant, true);
    setHistory((h) => [
      { amount: -grant, reason: 'дневная награда', at: new Date().toISOString() },
      ...h,
    ]);
    setClaimTick((x) => x + 1);
    return true;
  }, [credit]);

  /**
   * Покупка Y (пак): кладёт токены только в КУПЛЕННУЮ часть кошелька,
   * поэтому потолок бесплатных Y не двигается. Точка входа для оплаты.
   */
  const purchaseY = useCallback(
    (amount: number, reason: string): boolean => {
      if (!Number.isFinite(amount) || amount <= 0) return false;
      const add = Math.floor(amount);
      credit(add, false);
      setHistory((h) => [
        { amount: -add, reason: `покупка: ${reason}`, at: new Date().toISOString() },
        ...h,
      ]);
      return true;
    },
    [credit],
  );

  const welcomeIfNewUser = useCallback((): boolean => {
    if (window.localStorage.getItem(LS_WELCOME) === '1') return false;
    window.localStorage.setItem(LS_WELCOME, '1');
    credit(WELCOME_BONUS_Y, true);
    return true;
  }, [credit]);

  const resetBalance = useCallback((): void => {
    applyWallet({ balance: 0, earned: 0 });
    setHistory([]);
  }, [applyWallet]);

  const spend = useCallback(
    (amount: number, reason: string): boolean => {
      if (!Number.isFinite(amount) || amount <= 0) return false;
      const cost = Math.floor(amount);
      if (walletRef.current.balance < cost) return false;
      setHistory((h) => [{ amount: cost, reason, at: new Date().toISOString() }, ...h]);
      debit(cost);
      return true;
    },
    [debit],
  );

  const refund = useCallback(
    (amount: number, reason: string): void => {
      if (!Number.isFinite(amount) || amount <= 0) return;
      const back = Math.floor(amount);
      setHistory((h) => [
        { amount: -back, reason: `возврат: ${reason}`, at: new Date().toISOString() },
        ...h,
      ]);
      credit(back, false);
    },
    [credit],
  );

  const value = useMemo(
    () => ({
      balance: wallet.balance,
      claim,
      plan,
      setPlan,
      chat,
      spendChat,
      refundChat,
      buyChatMessages,
      spend,
      claimBonus,
      purchaseY,
      welcomeIfNewUser,
      resetBalance,
      refund,
      history,
    }),
    [
      wallet,
      claim,
      plan,
      setPlan,
      chat,
      spendChat,
      refundChat,
      buyChatMessages,
      spend,
      claimBonus,
      purchaseY,
      welcomeIfNewUser,
      resetBalance,
      refund,
      history,
    ],
  );

  return <YumeContext.Provider value={value}>{children}</YumeContext.Provider>;
}

export function useYume(): YumeContextValue {
  const ctx = useContext(YumeContext);
  if (!ctx) throw new Error('useYume must be used within YumeProvider');
  return ctx;
}
