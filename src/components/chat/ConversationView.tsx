import { useEffect, useRef } from 'react';
import { ArrowLeft, MessageCircle, Send, Sparkles } from 'lucide-react';
import { useLang } from '@/context/LanguageContext';
import SmartImage from '@/components/SmartImage';
import { AdultBadge } from './RosterCard';
import { CHAT_MESSAGE_COST_Y } from '@/services/chatEngine';
import type { AllowedModel, StoredChat } from '@/services/aiChat';
import type { ChatCharacterRow } from '@/utils/admin';

export interface ConversationViewProps {
  active: ChatCharacterRow; // диалог всегда с персонажем
  messages: StoredChat['messages'];
  thinking: boolean;
  error: string | null;
  draft: string;
  configured: boolean;
  balance: number;
  models: AllowedModel[];
  modelsError: string | null;
  modelId: string;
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

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [p.messages, p.thinking]);

  return (
    <div className="relative z-10 px-4 sm:px-6 lg:px-8 pt-24 pb-16 min-h-screen">
      <div className="max-w-4xl mx-auto flex flex-col h-[calc(100vh-9rem)]">
        <div className="flex items-center gap-3 mb-4 reveal">
          <button
            onClick={p.onBack}
            className="p-2 rounded-lg text-graphite-300 hover:text-white hover:bg-white/5"
            aria-label={t.chat.back}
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
            <p className="text-[11px] text-graphite-500">{t.chat.costPerMessage(CHAT_MESSAGE_COST_Y)}</p>
          </div>
          <div className="ml-auto flex items-center gap-1.5 text-yume-200 text-sm font-semibold">
            <Sparkles size={14} className="text-yume-400" />
            {p.balance} Y
          </div>
        </div>

        {/* Модели — алиасы admin-белого списка */}
        {p.configured && (
          <div className="rounded-2xl border border-white/10 bg-graphite-900/40 p-3 mb-4 reveal">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-graphite-400 mr-1">{t.chat.model}:</span>
              {p.modelsError && <span className="text-xs text-amber-300">{p.modelsError}</span>}
              {p.models.map((m) => (
                <button
                  key={m.id}
                  onClick={() => p.onModel(m.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-all ${
                    m.id === p.modelId
                      ? 'border-yume-500 bg-yume-500/15 text-yume-100'
                      : 'border-white/10 text-graphite-300 hover:text-white hover:border-white/25'
                  }`}
                >
                  {m.label}
                </button>
              ))}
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
            {p.messages.map((m) => (
              <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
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
              <div className="flex justify-start">
                <div className="rounded-2xl rounded-bl-md bg-graphite-800/80 border border-white/5 px-4 py-2.5 text-sm text-graphite-400">
                  {t.chat.thinking}
                </div>
              </div>
            )}
          </div>

          {p.error && (
            <div className="mx-4 mb-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              {p.error}
            </div>
          )}

          <div className="p-4 border-t border-white/10 flex items-center gap-2">
            <input
              value={p.draft}
              onChange={(e) => p.onDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') p.onSend();
              }}
              placeholder={t.chat.placeholder}
              disabled={!p.configured}
              className="flex-1 rounded-xl bg-graphite-800/60 border border-white/10 px-4 py-3 text-sm text-white placeholder:text-graphite-500 focus:outline-none focus:border-yume-400/40 disabled:opacity-50"
            />
            <button
              onClick={p.onSend}
              disabled={p.thinking || !p.configured}
              className="btn-primary shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
              title={t.chat.costPerMessage(CHAT_MESSAGE_COST_Y)}
            >
              <Send size={16} />
              <span className="hidden sm:inline">−{CHAT_MESSAGE_COST_Y} Y</span>
            </button>
          </div>
          <div className="px-4 pb-3 text-[11px] text-graphite-600">{t.chat.systemHint}</div>
        </div>
      </div>
    </div>
  );
}
