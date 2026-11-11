import { useEffect, useRef } from 'react';
import { ArrowLeft, MessageCircle, Plus, Send, Sparkles, Trash2 } from 'lucide-react';
import { useLang } from '@/context/LanguageContext';
import SmartImage from '@/components/SmartImage';
import { AdultBadge } from './RosterCard';
import ChatModelMenu from './ChatModelMenu';
import ChatTopUp from './ChatTopUp';
import type { StudioModel } from '@/services/aiModels';
import type { PlanId } from '@/constants/economy';
import type { ConversationMeta, StoredChat } from '@/services/aiChat';
import type { ChatCharacterRow } from '@/utils/admin';

export interface ConversationViewProps {
  active: ChatCharacterRow; // диалог всегда с персонажем
  /** Все диалоги с этим персонажем (сайдбар), свежие сверху. */
  conversations: ConversationMeta[];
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
  /** Тариф и остаток бесплатных сообщений — для подписи цены. */
  plan: PlanId;
  chatFreeLeft: number;
  chatFreeTotal: number;
  chatCostY: number;
  /** Очистка диалога (есть что чистить и запрос не в полёте). */
  canClear: boolean;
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

/**
 * Диалог (третий уровень вкладки): шапка с персонажем, выбор модели
 * из серверного белого списка, лента сообщений, ввод со стоимостью.
 */
export function ConversationView(p: ConversationViewProps) {
  const { t } = useLang();
  const scrollRef = useRef<HTMLDivElement>(null);
  // Подпись стоимости: пока есть бесплатные сообщения — показываем остаток.
  const chatCost = p.chatCostY;

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [p.messages, p.thinking]);

  // «Назад» закрывает открытое окно (AnyChars, часть 4): при открытом
  // подтверждении очистки Esc закрывает окно, а не уводит из чата.
  const { clearing, onClearCancel } = p;
  useEffect(() => {
    if (!clearing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClearCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [clearing, onClearCancel]);

  return (
    <div className="relative z-10 px-4 sm:px-6 lg:px-8 pt-24 pb-16 min-h-screen">
      <div className="max-w-4xl mx-auto flex flex-col h-[calc(100vh-9rem)]">
        <div className="flex items-center gap-3 mb-4 reveal">
          <button
          onClick={p.clearing ? p.onClearCancel : p.onBack}
            className="p-2 rounded-lg text-graphite-300 hover:text-white hover:bg-white/5"
            aria-label={p.clearing ? t.chat.clearChatNo : t.chat.back}
          >
            <ArrowLeft size={18} />
          </button>
          {p.active && (
            <div className="w-9 h-9 rounded-lg overflow-hidden border border-white/10 shrink-0">
              <SmartImage
                src={p.active.avatar_url ?? ''}
                alt={p.active.name}
                fallbackLabel={p.active.name}
                className="w-full h-full object-cover"
              />
            </div>
          )}
          <div>
            <h1 className="font-display text-xl font-bold text-white flex items-center gap-2">
              {p.active.name}
              {p.active?.category === 'adult' && <AdultBadge />}
            </h1>
            <p className="text-[11px] text-graphite-500">
              {p.chatFreeLeft > 0
                ? t.chat.freeLeft(p.chatFreeLeft, p.chatFreeTotal)
                : t.chat.costPerMessage(chatCost)}
            </p>
          </div>
          <div className="ml-auto flex items-center gap-1.5 text-yume-200 text-sm font-semibold">
            <Sparkles size={14} className="text-yume-400" />
            {p.balance} Y
          </div>
          {p.canClear && (
            <button
              onClick={p.onClearRequest}
              className="p-2 rounded-lg text-graphite-400 hover:text-red-300 hover:bg-white/5"
              title={t.chat.clearChat}
              aria-label={t.chat.clearChat}
            >
              <Trash2 size={18} />
            </button>
          )}
          <button
            onClick={p.onNewChat}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-white/10 text-graphite-300 hover:text-white hover:border-white/25 transition-all"
            title={t.chat.newChat}
          >
            <Plus size={14} />
            <span className="hidden sm:inline">{t.chat.newChat}</span>
          </button>
        </div>

        {/* Сайдбар диалогов этого персонажа (как в ChatGPT) */}
        {p.conversations.length > 0 && (
          <div className="rounded-2xl border border-white/10 bg-graphite-900/40 p-2 mb-4 reveal">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] uppercase tracking-wider text-graphite-600 font-bold px-1">
                {t.chat.chatsList}
              </span>
              {p.conversations.map((c) => {
                const active = c.key === p.currentKey;
                return (
                  <button
                    key={c.key}
                    onClick={() => !active && p.onSwitch(c.key)}
                    disabled={active}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium max-w-[220px] border transition-all ${
                      active
                        ? 'border-yume-500 bg-yume-500/15 text-yume-100'
                        : 'border-white/10 text-graphite-300 hover:text-white hover:border-white/25'
                    }`}
                    title={c.title || c.lastMessage || t.chat.newChat}
                  >
                    <span className="block truncate">{c.title || c.lastMessage || t.chat.newChat}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Модели — выпадающий список провайдер → модели (как в Студии) */}
        {p.configured && (
          <div className="rounded-2xl border border-white/10 bg-graphite-900/40 p-3 mb-4 reveal">
            <div className="flex items-center gap-2">
              <span className="text-xs text-graphite-400 mr-1">{t.chat.model}:</span>
              {p.modelsError && <span className="text-xs text-amber-300">{p.modelsError}</span>}
              <ChatModelMenu
                models={p.models}
                hiddenAdult={p.hiddenAdult}
                value={p.modelId}
                onChange={p.onModel}
                plan={p.plan}
                freeLeft={p.chatFreeLeft}
                freeTotal={p.chatFreeTotal}
              />
            </div>
          </div>
        )}

        <div className="rounded-2xl border border-white/10 bg-graphite-900/40 flex flex-col flex-1 min-h-0">
          <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-3">
            {p.messages.length === 0 && (
              <div className="h-full flex items-center justify-center text-center">
                <div>
                  <MessageCircle size={28} className="mx-auto mb-2 text-graphite-500" />
                  <p className="text-sm text-graphite-500 max-w-xs">{p.active.tagline ?? t.chat.emptyState}</p>
                </div>
              </div>
            )}
            {p.messages.map((m, i) => (
              <div
                key={m.id}
                className={`flex ${i >= p.messages.length - 4 ? 'msg-enter' : ''} ${
                  m.role === 'user' ? 'justify-end' : 'justify-start'
                }`}
              >
                <div
                  className={`max-w-[80%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                    m.role === 'user'
                      ? 'rounded-br-md bg-yume-500 text-white'
                      : 'rounded-bl-md bg-graphite-800/80 text-graphite-100 border border-white/5'
                  }`}
                >
                  {m.content}
                </div>
              </div>
            ))}
            {p.thinking && (
              <div className="flex justify-start msg-enter">
                <div className="rounded-2xl rounded-bl-md bg-graphite-800/80 border border-white/5 px-4 py-3 flex items-center gap-1.5">
                  <span className="sr-only">{t.chat.thinking}</span>
                  {[0, 1, 2].map((i) => (
                    <span
                      key={i}
                      className="typing-dot w-1.5 h-1.5 rounded-full bg-yume-300"
                      style={{ animationDelay: `${i * 0.15}s` }}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>

          {p.error && (
            <div className="mx-4 mb-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300 flex items-start gap-2">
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

          <ChatTopUp className="mx-4 mb-2" />

          <div className="p-4 border-t border-white/10 flex items-center gap-2">
            <input
              value={p.draft}
              onChange={(e) => p.onDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') p.onSend();
              }}
              placeholder={t.chat.placeholder}
              disabled={!p.configured}
              className="flex-1 min-w-0 rounded-xl bg-graphite-800/60 border border-white/10 px-4 py-3 text-sm text-white placeholder:text-graphite-500 focus:outline-none focus:border-yume-400/40 disabled:opacity-50"
            />
            <button
              onClick={p.onSend}
              disabled={p.thinking || !p.configured}
              className="btn-primary shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
              title={t.chat.costPerMessage(chatCost)}
            >
              <Send size={16} />
              <span className="hidden sm:inline">
                {p.chatFreeLeft > 0 ? t.chat.freeSend : `−${chatCost} Y`}
              </span>
            </button>
          </div>
          <div className="px-4 pb-3 text-[11px] text-graphite-600">{t.chat.systemHint}</div>
        </div>
      </div>

      {p.clearing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm card p-6">
            <p className="text-graphite-200 mb-4">{t.chat.clearChatConfirm}</p>
            <div className="flex gap-3">
              <button onClick={p.onClearCancel} className="btn-outline flex-1">
                {t.chat.clearChatNo}
              </button>
              <button
                onClick={p.onClearConfirm}
                className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl border border-red-500/40 bg-red-500/20 text-sm font-medium text-red-200 hover:bg-red-500/30 hover:text-white active:scale-95 transition-all"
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
