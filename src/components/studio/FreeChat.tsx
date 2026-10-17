import { useEffect, useRef, useState } from 'react';
import { MessageCircle, Send } from 'lucide-react';
import { useLang } from '@/context/LanguageContext';
import { useYume } from '@/context/YumeContext';
import { useAdultMode } from '@/context/AdultModeContext';
import {
  CHAT_MESSAGE_COST_Y,
  MAX_MESSAGES_PER_CHAT,
} from '@/services/chatEngine';
import {
  chatCompletion,
  fetchAllowedModels,
  loadFreeConversation,
  saveFreeConversation,
  type AllowedModel,
  type StoredChat,
} from '@/services/aiChat';

function msg(role: 'user' | 'assistant', content: string): StoredChat['messages'][number] {
  return { id: crypto.randomUUID(), role, content, at: new Date().toISOString() };
}

/**
 * Свободный чат Студии: разговор с моделью напрямую, без персонажа.
 * Сервер подставляет общую персону из ai_settings; модели — только из
 * серверного белого списка; 18+-модели — только при режиме 18+.
 * Диалог живёт в localStorage (тот же ключ «очистить чаты»).
 */
export default function FreeChat() {
  const { t } = useLang();
  const { spend, refund } = useYume();
  const { adult } = useAdultMode();

  const configured = Boolean((import.meta.env.VITE_SUPABASE_URL as string | undefined));

  const [models, setModels] = useState<AllowedModel[]>([]);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [modelId, setModelId] = useState('');
  const [messages, setMessages] = useState<StoredChat['messages']>(() => loadFreeConversation().messages);
  const [draft, setDraft] = useState('');
  const [thinking, setThinking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Модели — с сервера
  useEffect(() => {
    if (!configured) return;
    let alive = true;
    fetchAllowedModels()
      .then((list) => {
        if (!alive) return;
        setModels(list);
        if (list.length > 0) {
          setModelId((cur) => {
            if (cur && list.some((m) => m.id === cur)) return cur;
            const free = list.find((m) => !m.adult);
            return (free ?? list[0]).id;
          });
        }
      })
      .catch((e) => setModelsError(e instanceof Error ? e.message : 'Ошибка загрузки моделей'));
    return () => {
      alive = false;
    };
  }, [configured]);

  // 18+-модель стала недоступна — сбрасываем выбор
  useEffect(() => {
    const m = models.find((x) => x.id === modelId);
    if (m?.adult && !adult) {
      const free = models.find((x) => !x.adult);
      setModelId(free ? free.id : '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adult, models]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, thinking]);

  const visibleModels = models.filter((m) => !m.adult || adult);

  const persist = (next: StoredChat['messages']) => {
    setMessages(next);
    saveFreeConversation({
      messages: next.slice(-MAX_MESSAGES_PER_CHAT),
      modelId,
    });
  };

  const send = async () => {
    const text = draft.trim();
    if (!text) {
      setError(t.chat.inputEmpty);
      return;
    }
    const m = models.find((x) => x.id === modelId);
    if (!modelId || !m || (m.adult && !adult)) {
      setError(t.chat.notConnected);
      return;
    }
    setError(null);
    if (!spend(CHAT_MESSAGE_COST_Y, 'студия: свободный чат')) {
      setError(t.chat.notEnough(CHAT_MESSAGE_COST_Y));
      return;
    }

    const userMsg = msg('user', text);
    setDraft('');
    const next = [...messages, userMsg];
    setMessages(next);
    setThinking(true);

    try {
      const answer = await chatCompletion(
        next.map((x) => ({ role: x.role, content: x.content })),
        { modelId },
      );
      persist([...next, msg('assistant', answer)]);
    } catch (e) {
      refund(CHAT_MESSAGE_COST_Y, 'студия: свободный чат');
      setError(e instanceof Error ? e.message : t.chat.unknownError);
    } finally {
      setThinking(false);
    }
  };

  return (
    <div className="rounded-2xl border border-white/10 bg-graphite-900/60 overflow-hidden">
      <div className="p-4 border-b border-white/10 flex items-center gap-2 flex-wrap">
        <MessageCircle size={16} className="text-yume-300" />
        <span className="text-sm font-semibold text-white">{t.studioChat.title}</span>
        <span className="text-[11px] text-graphite-500">{t.chat.costPerMessage(CHAT_MESSAGE_COST_Y)}</span>
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          {modelsError && <span className="text-xs text-amber-300 mr-1">{modelsError}</span>}
          {visibleModels.map((m) => (
            <button
              key={m.id}
              onClick={() => setModelId(m.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-all ${
                m.id === modelId
                  ? 'border-yume-500 bg-yume-500/15 text-yume-100'
                  : 'border-white/10 text-graphite-300 hover:text-white hover:border-white/25'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      <div ref={scrollRef} className="h-72 overflow-y-auto p-4 space-y-3">
        {messages.length === 0 ? (
          <div className="h-full flex items-center justify-center text-center">
            <p className="text-sm text-graphite-500 max-w-xs">{t.studioChat.empty}</p>
          </div>
        ) : (
          messages.map((m) => (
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
          ))
        )}
        {thinking && (
          <div className="flex justify-start">
            <div className="rounded-2xl rounded-bl-md bg-graphite-800/80 border border-white/5 px-4 py-2.5 text-sm text-graphite-400">
              {t.chat.thinking}
            </div>
          </div>
        )}
      </div>

      {error && (
        <div className="mx-4 mb-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
          {error}
        </div>
      )}

      <div className="p-4 border-t border-white/10 flex items-center gap-2">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') send();
          }}
          placeholder={t.chat.placeholder}
          disabled={!configured}
          className="flex-1 rounded-xl bg-graphite-800/60 border border-white/10 px-4 py-2.5 text-sm text-white placeholder:text-graphite-500 focus:outline-none focus:border-yume-400/40 disabled:opacity-50"
        />
        <button
          onClick={send}
          disabled={thinking || !configured}
          className="btn-primary shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
          title={t.chat.costPerMessage(CHAT_MESSAGE_COST_Y)}
        >
          <Send size={16} />
        </button>
      </div>
      <div className="px-4 pb-3 text-[11px] text-graphite-600">{t.chat.systemHint}</div>
    </div>
  );
}
