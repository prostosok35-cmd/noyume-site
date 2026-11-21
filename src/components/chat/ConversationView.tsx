import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Gift,
  MessageCircle,
  Plus,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { useLang } from '@/context/LanguageContext';
import SmartImage from '@/components/SmartImage';
import { AdultBadge } from './RosterCard';
import ChatModelMenu from './ChatModelMenu';
import type { StudioModel } from '@/services/aiModels';
import type { PlanId } from '@/constants/economy';
import type { ClaimState } from '@/context/YumeContext';
import type { ConversationMeta, StoredChat } from '@/services/aiChat';
import type { ChatCharacterRow } from '@/utils/admin';

/** Строка левого списка: диалог вместе со своим персонажем. */
export interface ChatThread extends ConversationMeta {
  character: ChatCharacterRow;
}

export interface ConversationViewProps {
  active: ChatCharacterRow; // диалог всегда с персонажем
  /** Все диалоги со всеми персонажами (сайдбар-мессенджер), свежие сверху. */
  conversations: ChatThread[];
  /** Ключ активного диалога (для переключения). */
  currentKey: string;
  /** Создать новый диалог с этим же персонажем. */
  onNewChat: () => void;
  /** Переключить диалог из сайдбара. */
  onSwitch: (convKey: string) => void;
  /** Закрыть ленту ошибок (крестик), чтобы не висела до конца сессии. */
  onErrorDismiss: () => void;
  messages: StoredChat['messages'];
  thinking: boolean;
  error: string | null;
  draft: string;
  configured: boolean;
  balance: number;
  models: StudioModel[];
  modelsError: string | null;
  /** Сколько 18+ моделей скрыто без взрослого режима. */
  hiddenAdult?: number;
  modelId: string;
  /** Тариф и остаток бюджета чата — для подписи цены. */
  plan: PlanId;
  /** Остаток и весь дневной бюджет в копейках. */
  chatBudgetLeft: number;
  chatBudgetTotal: number;
  /** Купленный Y чата — отдельно от бесплатного дневного бюджета. */
  chatBalance: number;
  /** Типичная стоимость реплики выбранной модели, копейки. */
  chatCostKopecks: number;
  /** Дневная награда: Y + доля Y-бюджета чата. */
  claim: ClaimState;
  onClaim: () => Promise<boolean>;
  /** Очистка диалога (есть что чистить и запрос не в полёте). */
  canClear: boolean;
  /** Открыть подтверждение очистки. */
  onClearRequest: () => void;
  /** Модал подтверждения открыт — рисуется здесь же. */
  clearing: boolean;
  onClearConfirm: () => void;
  onClearCancel: () => void;
  onBack: () => void;
  onDraft: (v: string) => void;
  onSend: () => void;
  onModel: (id: string) => void;
}

type Row =
  | { kind: 'day'; key: string; label: string }
  | {
      kind: 'msg';
      key: string;
      message: StoredChat['messages'][number];
      first: boolean;
      last: boolean;
    };

/**
 * Диалог в стиле мессенджера: слева список чатов и ежедневная награда,
 * справа лента с пузырями, датами и временем. Мобильная версия — один
 * столбец с кнопкой «назад» и горизонтальным переключением чатов.
 */
export function ConversationView(p: ConversationViewProps) {
  const { t, lang } = useLang();
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [claiming, setClaiming] = useState(false);
  /** Мобильный список чатов: выезжает слева по кнопке, а не строкой сверху. */
  const [chatsOpen, setChatsOpen] = useState(false);

  const locale = lang === 'ru' ? 'ru-RU' : 'en-US';
  const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

  const timeOf = (iso: string): string => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  };

  const conversationTime = (iso: string): string => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const now = new Date();
    if (dayKey(d) === dayKey(now)) return timeOf(iso);
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    if (dayKey(d) === dayKey(yesterday)) return t.chat.yesterday;
    return d.toLocaleDateString(locale, { day: '2-digit', month: '2-digit' });
  };

  const dayLabel = (iso: string): string => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const now = new Date();
    if (dayKey(d) === dayKey(now)) return t.chat.today;
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    if (dayKey(d) === dayKey(yesterday)) return t.chat.yesterday;
    return d.toLocaleDateString(locale, { day: 'numeric', month: 'long' });
  };

  // Группируем подряд идущие реплики одного автора и вставляем даты.
  const rows: Row[] = [];
  p.messages.forEach((message, i) => {
    const current = new Date(message.at);
    const previous = p.messages[i - 1];
    const next = p.messages[i + 1];
    const currentKey = Number.isNaN(current.getTime())
      ? ''
      : dayKey(current);
    const previousKey = previous && !Number.isNaN(new Date(previous.at).getTime())
      ? dayKey(new Date(previous.at))
      : null;
    const nextKey = next && !Number.isNaN(new Date(next.at).getTime())
      ? dayKey(new Date(next.at))
      : null;

    if (i === 0 || (currentKey && previousKey && currentKey !== previousKey)) {
      rows.push({
        kind: 'day',
        key: `day-${message.at}-${i}`,
        label: dayLabel(message.at),
      });
    }

    rows.push({
      kind: 'msg',
      key: message.id || `msg-${message.at}-${i}`,
      message,
      first: !previous || previous.role !== message.role || currentKey !== previousKey,
      last: !next || next.role !== message.role || currentKey !== nextKey,
    });
  });

  const chatCost = p.chatCostKopecks;
  const claimLabel = p.claim.ready ? t.yume.claimNow() : t.yume.claimDone;

  const handleClaim = async () => {
    if (claiming) return;
    setClaiming(true);
    try {
      await p.onClaim();
    } finally {
      setClaiming(false);
    }
  };

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [p.messages, p.thinking, p.currentKey]);

  // Поле ввода растёт под длинную реплику, но не выше 10 строк.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [p.draft]);

  // Esc при открытом подтверждении очистки закрывает окно, а не уводит из чата.
  useEffect(() => {
    if (!p.clearing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') p.onClearCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [p.clearing, p.onClearCancel]);

  // Список чатов на телефоне: фон не скроллится, Esc закрывает панель.
  useEffect(() => {
    if (!chatsOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setChatsOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', onKey);
    };
  }, [chatsOpen]);

  // Переключили чат — панель больше не нужна.
  useEffect(() => {
    setChatsOpen(false);
  }, [p.currentKey]);

  /** Список диалогов — один и тот же в сайдбаре на десктопе и в панели на телефоне. */
  const chatItems =
    p.conversations.length === 0 ? (
      <p className="px-2 py-4 text-xs text-graphite-500">{t.chat.noChats}</p>
    ) : (
      p.conversations.map((c) => {
        const active = c.key === p.currentKey;
        return (
          <button
            key={c.key}
            onClick={() => {
              if (active) return;
              p.onSwitch(c.key);
              setChatsOpen(false);
            }}
            disabled={active}
            className={`mb-0.5 flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors ${
              active
                ? 'border border-yume-400/25 bg-yume-500/15'
                : 'border border-transparent hover:bg-white/5'
            }`}
          >
            <div className="h-10 w-10 shrink-0 overflow-hidden rounded-full border border-white/10">
              <SmartImage
                src={c.character.avatar_url ?? ''}
                alt={c.character.name}
                fallbackLabel={c.character.name}
                className="h-full w-full object-cover"
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <span
                  className={`truncate text-[10px] font-medium ${
                    active ? 'text-yume-200/80' : 'text-graphite-400'
                  }`}
                >
                  {c.character.name}
                </span>
                <span className="shrink-0 text-[10px] text-graphite-600">
                  {conversationTime(c.updatedAt)}
                </span>
              </div>
              <p
                className={`mt-0.5 truncate text-[13px] ${
                  active ? 'font-semibold text-white' : 'font-medium text-graphite-200'
                }`}
              >
                {c.title || t.chat.newChat}
              </p>
              <p
                className={`mt-0.5 truncate text-[10px] ${
                  active ? 'text-yume-200/70' : 'text-graphite-500'
                }`}
              >
                {c.lastMessage || t.chat.noMessages}
              </p>
            </div>
          </button>
        );
      })
    );

  return (
    <div className="relative z-10 flex h-full flex-col overflow-hidden bg-graphite-950 px-2 pb-2 pt-16 sm:px-4 lg:px-6">
      <div className="mx-auto h-full min-h-0 w-full max-w-6xl">
        <div className="grid h-full min-h-0 overflow-hidden rounded-2xl border border-white/10 bg-graphite-950/80 shadow-2xl shadow-black/30 sm:rounded-3xl lg:grid-cols-[300px_minmax(0,1fr)]">
          {/* Сайдбар: список чатов и ежедневная награда */}
          <aside className="hidden min-h-0 flex-col border-r border-white/10 bg-graphite-900/70 lg:flex">
            <div className="shrink-0 border-b border-white/5 px-4 pb-3 pt-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-yume-400/25 bg-yume-500/15 text-yume-300">
                    <MessageCircle size={18} />
                  </div>
                  <div>
                    <p className="font-display text-lg font-bold leading-none text-white">
                      {t.chat.messengerChats}
                    </p>
                    <p className="mt-1 text-[10px] text-graphite-500">NoYume</p>
                  </div>
                </div>
                <button
                  onClick={p.onNewChat}
                  className="rounded-lg p-2 text-graphite-300 transition-colors hover:bg-white/5 hover:text-white"
                  title={t.chat.newChat}
                  aria-label={t.chat.newChat}
                >
                  <Plus size={18} />
                </button>
              </div>

              {p.claim.ready && (
                <button
                  onClick={() => void handleClaim()}
                  disabled={claiming}
                  className="mt-3 w-full rounded-xl border border-yume-400/30 bg-yume-500/10 p-3 text-left transition-colors hover:bg-yume-500/15 disabled:opacity-60"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-xs font-semibold text-yume-100">
                      <Gift size={14} /> {t.chat.dailyReward}
                    </span>
                    <span className="text-[10px] font-semibold text-yume-300">
                      {t.chat.dailyClaim} →
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-graphite-300">{claimLabel}</p>
                </button>
              )}
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
              <p className="px-2 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-graphite-600">
                {t.chat.chatsList}
              </p>
              {chatItems}
            </div>

            <div className="shrink-0 border-t border-white/5 px-4 py-3">
              <p className="text-[10px] text-graphite-400">
                {t.chat.freeLimitNote(p.chatBudgetLeft, p.chatBudgetTotal, p.chatBalance)}
              </p>
              <p className="mt-1 text-[10px] text-graphite-600">{t.chat.savedOnServer}</p>
            </div>
          </aside>

          {/* Правая часть: сам диалог */}
          <section className="flex min-h-0 min-w-0 flex-col overflow-hidden bg-graphite-950/60">
            <header className="flex shrink-0 items-center gap-2 border-b border-white/10 bg-graphite-900/75 px-2.5 py-2.5 backdrop-blur sm:px-4">
              <button
                onClick={p.onBack}
                className="rounded-lg p-2 text-graphite-300 transition-colors hover:bg-white/5 hover:text-white lg:hidden"
                aria-label={t.chat.back}
              >
                <ArrowLeft size={18} />
              </button>
              <div className="h-9 w-9 shrink-0 overflow-hidden rounded-full border border-white/10">
                <SmartImage
                  src={p.active.avatar_url ?? ''}
                  alt={p.active.name}
                  fallbackLabel={p.active.name}
                  className="h-full w-full object-cover"
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 items-center gap-2">
                  <h1 className="truncate font-display text-base font-bold text-white sm:text-lg">
                    {p.active.name}
                  </h1>
                  {p.active.category === 'adult' && <AdultBadge />}
                </div>
                <p className="truncate text-[11px] text-graphite-400">
                  {p.thinking ? t.chat.thinking : t.chat.aiCharacter}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  onClick={() => setChatsOpen(true)}
                  className="relative rounded-lg p-2 text-graphite-300 transition-colors hover:bg-white/5 hover:text-white lg:hidden"
                  title={t.chat.chatsList}
                  aria-label={t.chat.chatsList}
                >
                  <MessageCircle size={18} />
                  {p.conversations.length > 0 && (
                    <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-yume-500 px-1 text-[9px] font-bold leading-none text-white">
                      {p.conversations.length}
                    </span>
                  )}
                </button>
                {p.canClear && (
                  <button
                    onClick={p.onClearRequest}
                    className="rounded-lg p-2 text-graphite-400 transition-colors hover:bg-white/5 hover:text-red-300"
                    title={t.chat.clearChat}
                    aria-label={t.chat.clearChat}
                  >
                    <Trash2 size={17} />
                  </button>
                )}
                <button
                  onClick={p.onNewChat}
                  className="flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-xs font-medium text-graphite-300 transition-all hover:border-white/25 hover:text-white"
                  title={t.chat.newChat}
                  aria-label={t.chat.newChat}
                >
                  <Plus size={15} />
                  <span className="hidden md:inline">{t.chat.newChat}</span>
                </button>
              </div>
            </header>

            {/* Модель и остаток Y-бюджета — одной компактной строкой */}
            <div className="flex shrink-0 items-center gap-2 border-b border-white/5 bg-graphite-900/40 px-3 py-1.5">
              <span className="shrink-0 text-[10px] uppercase tracking-wide text-graphite-600">
                {t.chat.model}
              </span>
              <div className="min-w-0">
                <ChatModelMenu
                  models={p.models}
                  hiddenAdult={p.hiddenAdult}
                  value={p.modelId}
                  onChange={p.onModel}
                  plan={p.plan}
                  chatBalance={p.chatBalance}
                />
              </div>
              <span className="ml-auto hidden text-[10px] text-graphite-500 sm:inline">
                {t.chat.freeLimitNote(p.chatBudgetLeft, p.chatBudgetTotal, p.chatBalance)}
              </span>
            </div>

            {p.claim.ready && (
              <button
                onClick={() => void handleClaim()}
                disabled={claiming}
                className="mx-3 mt-2 flex shrink-0 items-center justify-between gap-2 rounded-xl border border-yume-400/30 bg-yume-500/10 px-3 py-2 text-left transition-colors hover:bg-yume-500/15 disabled:opacity-60 lg:hidden"
              >
                <span className="flex min-w-0 items-center gap-1.5 text-[11px] font-semibold text-yume-100">
                  <Gift size={14} />
                  <span className="truncate">{t.chat.dailyReward}</span>
                </span>
                <span className="shrink-0 text-[10px] font-semibold text-yume-300">{claimLabel}</span>
              </button>
            )}

            <div
              ref={scrollRef}
              className="chat-wallpaper min-h-0 flex-1 overflow-y-auto px-2.5 py-4 sm:px-6"
            >
              {p.messages.length === 0 && !p.thinking ? (
                <div className="flex h-full flex-col items-center justify-center px-6 text-center">
                  <div className="mb-3 h-16 w-16 overflow-hidden rounded-full border border-white/10 opacity-80">
                    <SmartImage
                      src={p.active.avatar_url ?? ''}
                      alt={p.active.name}
                      fallbackLabel={p.active.name}
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <p className="max-w-sm text-sm text-graphite-400">
                    {p.active.tagline ?? t.chat.emptyState}
                  </p>
                  <p className="mt-2 text-[11px] text-graphite-600">{t.chat.savedOnServer}</p>
                </div>
              ) : (
                <div className="space-y-0.5">
                  {rows.map((row) =>
                    row.kind === 'day' ? (
                      <div key={row.key} className="flex justify-center py-3">
                        <span className="rounded-full border border-white/5 bg-graphite-900/80 px-2.5 py-1 text-[10px] font-medium text-graphite-500">
                          {row.label}
                        </span>
                      </div>
                    ) : (
                      <div
                        key={row.key}
                        className={`flex items-end gap-2 ${
                          row.message.role === 'user' ? 'justify-end' : 'justify-start'
                        } ${row.last ? 'mb-2.5' : 'mb-0.5'}`}
                      >
                        {row.message.role === 'assistant' &&
                          (row.first ? (
                            <div className="mb-0.5 h-7 w-7 shrink-0 overflow-hidden rounded-full border border-white/10">
                              <SmartImage
                                src={p.active.avatar_url ?? ''}
                                alt={p.active.name}
                                fallbackLabel={p.active.name}
                                className="h-full w-full object-cover"
                              />
                            </div>
                          ) : (
                            <div className="w-7 shrink-0" />
                          ))}
                        <div
                          className={`flex max-w-[85%] flex-col sm:max-w-[75%] ${
                            row.message.role === 'user' ? 'items-end' : 'items-start'
                          }`}
                        >
                          {row.message.role === 'assistant' && row.first && (
                            <span className="mb-1 px-1 text-[10px] font-medium text-yume-300/80">
                              {p.active.name}
                            </span>
                          )}
                          <div
                            className={`px-3.5 py-2 text-sm leading-relaxed whitespace-pre-wrap ${
                              row.message.role === 'user'
                                ? 'rounded-2xl rounded-br-md bg-yume-500 text-white shadow-lg shadow-yume-500/10'
                                : 'rounded-2xl rounded-bl-md border border-white/5 bg-graphite-800/90 text-graphite-100'
                            } ${row.first ? '' : row.message.role === 'user' ? 'rounded-tr-md' : 'rounded-tl-md'}`}
                          >
                            {row.message.content}
                            <span
                              className={`float-right ml-3 mt-1 text-[10px] leading-none ${
                                row.message.role === 'user'
                                  ? 'text-white/60'
                                  : 'text-graphite-500'
                              }`}
                            >
                              {timeOf(row.message.at)}
                            </span>
                          </div>
                        </div>
                      </div>
                    ),
                  )}

                  {p.thinking && (
                    <div className="mb-2 flex items-end justify-start gap-2">
                      <div className="h-7 w-7 shrink-0 overflow-hidden rounded-full border border-white/10">
                        <SmartImage
                          src={p.active.avatar_url ?? ''}
                          alt={p.active.name}
                          fallbackLabel={p.active.name}
                          className="h-full w-full object-cover"
                        />
                      </div>
                      <div className="flex items-center gap-1.5 rounded-2xl rounded-bl-md border border-white/5 bg-graphite-800/90 px-4 py-3">
                        <span className="sr-only">{t.chat.thinking}</span>
                        {[0, 1, 2].map((i) => (
                          <span
                            key={i}
                            className="typing-dot h-1.5 w-1.5 rounded-full bg-yume-300"
                            style={{ animationDelay: `${i * 0.15}s` }}
                          />
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {p.error && (
              <div className="mx-3 mb-1 flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                <span className="flex-1">{p.error}</span>
                <button
                  onClick={p.onErrorDismiss}
                  className="shrink-0 text-red-200/70 hover:text-white"
                  aria-label="×"
                >
                  ×
                </button>
              </div>
            )}

            <div className="shrink-0 border-t border-white/10 bg-graphite-900/80 px-2.5 py-2.5 sm:px-4">
              <div className="flex items-end gap-2 rounded-2xl border border-white/10 bg-graphite-800/60 p-1.5 transition-colors focus-within:border-yume-400/40">
                <textarea
                  ref={inputRef}
                  rows={1}
                  value={p.draft}
                  onChange={(e) => p.onDraft(e.target.value)}
                  onKeyDown={(e) => {
                    // Enter — отправить, Shift+Enter — перенос строки. Во время
                    // ввода через IME (китайская/японская раскладка) Enter не шлёт.
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      p.onSend();
                    }
                  }}
                  placeholder={t.chat.placeholder}
                  disabled={!p.configured}
                  className="min-w-0 flex-1 resize-none rounded-xl bg-transparent px-2.5 py-2 text-sm leading-relaxed text-white placeholder:text-graphite-500 focus:outline-none disabled:opacity-50"
                />
                <button
                  onClick={p.onSend}
                  disabled={p.thinking || !p.configured}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-yume-500 text-white shadow-lg shadow-yume-500/20 transition-all hover:bg-yume-400 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
                  title={t.chat.freeRepliesLine(chatCost, 0, 0, p.chatBalance)}
                  aria-label={t.chat.freeSend}
                >
                  <Send size={17} />
                </button>
              </div>
              <div className="mt-1 flex items-center justify-between gap-3 px-1 text-[10px] text-graphite-600">
                <span className="truncate">{t.chat.systemHint}</span>
                <span className="shrink-0 font-medium text-graphite-500">
                  {t.chat.freeRepliesLine(chatCost, 0, 0, p.chatBalance)}
                </span>
              </div>
            </div>
          </section>
        </div>
      </div>

      {/* Список чатов на телефоне: выезжает слева по кнопке в шапке. */}
      {chatsOpen &&
        createPortal(
          <div className="fixed inset-0 z-[80] lg:hidden">
            <div
              className="chat-menu-overlay absolute inset-0 bg-black/60 backdrop-blur-[2px]"
              onClick={() => setChatsOpen(false)}
              aria-hidden
            />
            <aside className="chat-drawer-in absolute inset-y-0 left-0 flex w-[86%] max-w-xs flex-col border-r border-white/10 bg-graphite-900 shadow-2xl shadow-black/50">
              <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/5 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate font-display text-lg font-bold leading-none text-white">
                    {t.chat.chatsList}
                  </p>
                  <p className="mt-1 truncate text-[11px] text-graphite-500">NoYume</p>
                </div>
                <button
                  onClick={() => setChatsOpen(false)}
                  aria-label={t.chat.closeMenu}
                  className="shrink-0 rounded-lg p-2 text-graphite-400 transition-colors hover:bg-white/5 hover:text-white"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="shrink-0 px-3 py-2">
                <button
                  onClick={() => {
                    setChatsOpen(false);
                    p.onNewChat();
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-yume-400/30 bg-yume-500/10 px-3 py-2 text-sm font-semibold text-yume-100 transition-colors hover:bg-yume-500/15"
                >
                  <Plus size={15} />
                  {t.chat.newChat}
                </button>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto px-2 py-1">{chatItems}</div>

              <div className="shrink-0 border-t border-white/5 px-4 py-3">
                <p className="text-[10px] text-graphite-400">
                  {t.chat.freeLimitNote(p.chatBudgetLeft, p.chatBudgetTotal, p.chatBalance)}
                </p>
                <p className="mt-1 text-[10px] text-graphite-600">{t.chat.savedOnServer}</p>
              </div>
            </aside>
          </div>,
          document.body,
        )}

      {p.clearing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto overscroll-contain bg-black/60 p-4 backdrop-blur-sm">
          <div className="my-auto w-full max-w-sm rounded-2xl border border-white/10 bg-graphite-900 p-6">
            <p className="mb-4 text-graphite-200">{t.chat.clearChatConfirm}</p>
            <div className="flex gap-3">
              <button onClick={p.onClearCancel} className="btn-outline flex-1">
                {t.chat.clearChatNo}
              </button>
              <button
                onClick={p.onClearConfirm}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl border border-red-500/40 bg-red-500/20 px-5 py-2.5 text-sm font-medium text-red-200 transition-all hover:bg-red-500/30 hover:text-white active:scale-95"
              >
                {t.chat.clearChatYes}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
