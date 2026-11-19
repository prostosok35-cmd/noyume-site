import { useEffect, useRef, useState } from 'react';
import { MessageCircle, Send, Plus, Trash2, Pencil, Check, X } from 'lucide-react';
import { useLang } from '@/context/LanguageContext';
import { useYume } from '@/context/YumeContext';
import { useAdultMode } from '@/context/AdultModeContext';
import { MAX_MESSAGES_PER_CHAT } from '@/services/chatEngine';
import {
  chatMessageKopecks,
  fetchChatModels,
  isChatModelAvailable,
  type StudioModel,
} from '@/services/aiModels';
import ChatModelMenu from '@/components/chat/ChatModelMenu';
import {
  ChatPaymentError,
  chatCompletion,
  createFreeConversation,
  deleteConversation,
  getActiveFreeKey,
  historyAfterSummary,
  listConversations,
  listConversationsRemote,
  loadConversation,
  loadFreeConversation,
  maybeCompactConversation,
  renameConversation,
  saveDraft,
  saveFreeConversation,
  setActiveFreeKey,
  type ConversationMeta,
  type StoredChat,
} from '@/services/aiChat';
import { providerErrorMessage } from '@/services/providerErrors';

function msg(role: 'user' | 'assistant', content: string): StoredChat['messages'][number] {
  return { id: crypto.randomUUID(), role, content, at: new Date().toISOString() };
}

/**
 * Свободный чат Студии: несколько параллельных диалогов с сайдбаром
 * (как в ChatGPT) — создать, переключить, переименовать, удалить.
 * Сервер подставляет общую персону из ai_settings; модели — только из
 * серверного белого списка; 18+-модели — только при режиме 18+.
 * Диалоги живут в localStorage (тот же ключ «очистить чаты» в Настройках).
 */
export default function FreeChat() {
  const { t } = useLang();
  const { plan, chat, refresh } = useYume();
  const { adult } = useAdultMode();

  const configured = Boolean((import.meta.env.VITE_SUPABASE_URL as string | undefined));

  const [models, setModels] = useState<StudioModel[]>([]);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [modelId, setModelId] = useState('');
  const [convKey, setConvKey] = useState<string>(() => getActiveFreeKey() ?? '');
  const [messages, setMessages] = useState<StoredChat['messages']>(() =>
    getActiveFreeKey() ? loadFreeConversation().messages : [],
  );
  const [chatList, setChatList] = useState<ConversationMeta[]>([]);
  const [draft, setDraft] = useState('');
  const [thinking, setThinking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [renamingKey, setRenamingKey] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const thinkingRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const refreshList = () => setChatList(listConversations().filter((c) => c.key.startsWith('studio:')));

  /** Серверный список: чаты с других браузеров/после чистки кэша видны тоже. */
  useEffect(() => {
    let alive = true;
    listConversationsRemote()
      .then((remote) => {
        if (!alive) return;
        const studio = remote.filter((c) => c.key.startsWith('studio:'));
        if (studio.length > 0) {
          setChatList((cur) => {
            const have = new Set(cur.map((c) => c.key));
            return [...cur, ...studio.filter((c) => !have.has(c.key))];
          });
        }
      })
      .catch(() => {/* сервер недоступен — остаёмся на локальном списке */});
    return () => {
      alive = false;
    };
  }, []);

  /** Сохранить черновик текущего свободного чата (перед сменой/при вводе). */
  const saveDraftIfAny = () => {
    if (convKey) saveDraft(convKey, draft);
  };

  useEffect(() => {
    refreshList();
  }, [messages]);

  // Модели — из каталога ai_models (kind='chat'), с провайдером и здоровьем
  useEffect(() => {
    if (!configured) return;
    let alive = true;
    fetchChatModels()
      .then((list) => {
        if (!alive) return;
        setModels(list);
        if (list.length > 0) {
          setModelId((cur) => {
            if (cur && list.some((m) => m.id === cur)) return cur;
            // Дефолт — самая дешёвая живая SFW-модель: флагман стоит 2 Y,
            // и он не должен оказываться выбранным без ведома человека.
            const usable = list
              .filter((m) => m.rating === 'sfw' && m.health_status !== 'down')
              .sort((a, b) => a.price_y - b.price_y);
            return (usable[0] ?? list[0]).id;
          });
        }
      })
      .catch((e) => setModelsError(e instanceof Error ? e.message : 'Ошибка загрузки моделей'));
    return () => {
      alive = false;
    };
  }, [configured]);

  // 18+ или тариф сделали выбранную модель недоступной — уводим на первую
  // открытую. Закрытые модели остаются в меню с замком, но выбрать их нельзя.
  useEffect(() => {
    if (models.length === 0) return;
    setModelId((cur) => {
      const selected = models.find((x) => x.id === cur);
      if (selected && isChatModelAvailable(selected, plan, adult)) return cur;
      const usable = models.filter((m) => isChatModelAvailable(m, plan, adult));
      return (usable.find((m) => m.health_status !== 'down') ?? usable[0])?.id ?? '';
    });
  }, [adult, models, plan]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, thinking]);

  // Поле ввода растёт под длинную реплику, но не выше 10 строк.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [draft]);

  const visibleModels = models.filter((m) => m.rating === 'sfw' || adult);
  // Без 18+ Venice-модели исчезают целиком: показываем, сколько скрыто,
  // иначе кажется, что в каталоге только Vibecode.
  const hiddenAdult = adult ? 0 : models.filter((m) => m.rating === 'adult').length;

  /// Цена реплики сверх Y-бюджета — по цене выбранной модели
  /// (в каталоге может быть дороже базовой, тогда и спишется столько же).
  const activeModel = models.find(
    (m) => m.id === modelId && isChatModelAvailable(m, plan, adult),
  );
  const perMessageKopecks = activeModel ? chatMessageKopecks(activeModel) : 5;

  const persist = (next: StoredChat['messages']) => {
    setMessages(next);
    if (convKey) {
      saveFreeConversation({
        messages: next.slice(-MAX_MESSAGES_PER_CHAT),
        modelId,
      });
      refreshList();
    }
  };

  /** Новый пустой чат и сразу активный. */
  const startNewChat = () => {
    saveDraftIfAny(); // уходим из текущего — сохраняем его черновик
    const key = createFreeConversation();
    setConvKey(key);
    setMessages([]);
    setDraft('');
    setError(null);
    refreshList();
  };

  /** Переключиться на другой чат из сайдбара. */
  const switchTo = (key: string) => {
    if (key === convKey) return;
    setActiveFreeKey(key);
    const stored = loadConversation(key);
    setConvKey(key);
    setMessages(stored.messages);
    setDraft(stored.draft ?? ''); // свой черновик этого диалога (AnyChars, часть 3)
    if (stored.modelId && models.some((m) => m.id === stored.modelId)) setModelId(stored.modelId);
    setError(null);
  };

  /** Удалить чат (с подтверждением сайдбара). */
  const removeChat = (key: string) => {
    deleteConversation(key);
    setConfirmDeleteKey(null);
    if (key === convKey) {
      // Удалили активный — переключаемся на последний оставшийся либо пустой.
      const rest = listConversations().filter((c) => c.key.startsWith('studio:'));
      if (rest.length > 0) {
        switchTo(rest[0].key);
      } else {
        startNewChat();
      }
    } else {
      refreshList();
    }
  };

  const send = async () => {
    const text = draft.trim();
    if (!text) {
      setError(t.chat.inputEmpty);
      return;
    }
    // Нет открытого чата — создаём на лету, чтобы сообщение не пропало.
    let key = convKey;
    if (!key) {
      key = createFreeConversation();
      setConvKey(key);
      refreshList();
    }
    const m = models.find((x) => x.id === modelId);
    if (!modelId || !m || (m.rating === 'adult' && !adult)) {
      setError(t.chat.notConnected);
      return;
    }
    if (thinkingRef.current) return;
    setError(null);
    // Недельный Y-бюджет, старый пакет или баланс Y списывает сам ai-proxy
    // перед вызовом провайдера — клиент не может отправить сообщение бесплатно.

    const userMsg = msg('user', text);
    setDraft('');
    if (key) saveDraft(key, '');
    const next = [...messages, userMsg];
    setMessages(next);
    setThinking(true);
    thinkingRef.current = true;

    try {
      // Старая часть диалога уже сжата — отправляем память + последние
      // реплики, чтобы не оплачивать всю историю на каждом ходу.
      const stored = convKey ? loadConversation(convKey) : null;
      const historyToSend = historyAfterSummary(next, stored?.summaryUpTo);
      // Прокси ищет модель по api_id провайдера — UUID строки он не знает
      // и отвечал 403 «Model is not allowed».
      const answer = await chatCompletion(
        historyToSend.map((x) => ({ role: x.role, content: x.content })),
        {
          modelId: m.api_id,
          provider: m.provider,
          summary: stored?.summary,
        },
      );
      const finished = [...next, msg('assistant', answer)];
      persist(finished);
      if (convKey) maybeCompactConversation(convKey, finished);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setError(
        e instanceof ChatPaymentError
          ? t.chat.notEnough(e.need)
          : /not configured|ключ провайдера не настроен/i.test(message)
            ? t.chat.notConnected
            : providerErrorMessage(e, t.chat.unknownError),
      );
      // Сбой: не теряем юзер-сообщение, сохраняем его в диалог
      if (key) {
        saveFreeConversation({ messages: next.slice(-MAX_MESSAGES_PER_CHAT), modelId });
        refreshList();
      }
      setMessages(next);
    } finally {
      // Прокси уже списал/вернул Y-бюджет — обновляем снимок кошелька.
      void refresh();
      setThinking(false);
      thinkingRef.current = false;
    }
  };

  const titleOf = (c: ConversationMeta): string => c.title || c.lastMessage || t.studioChat.title;

  return (
    <div className="rounded-2xl border border-white/10 bg-graphite-900/60 overflow-hidden">
      <div className="p-4 border-b border-white/10 flex items-center gap-2 flex-wrap">
        <MessageCircle size={16} className="text-yume-300" />
        <span className="text-sm font-semibold text-white">{t.studioChat.title}</span>
        <span className="text-[11px] text-graphite-500">
          {chat.costLeft > 0 || chat.balance > 0
            ? t.chat.freeLimitNote(chat.costLeft, chat.costTotal, chat.balance)
            : t.chat.quotaRenews}
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          {/* На телефоне список чатов скрыт, поэтому «новый чат» — здесь */}
          <button
            onClick={startNewChat}
            className="sm:hidden p-1.5 rounded-lg border border-white/10 text-graphite-300 hover:text-white"
            title={t.chat.newChat}
            aria-label={t.chat.newChat}
          >
            <Plus size={14} />
          </button>
          {modelsError && <span className="text-xs text-amber-300 mr-1">{modelsError}</span>}
          <ChatModelMenu
            models={visibleModels}
            value={modelId}
            onChange={setModelId}
            plan={plan}
            freeLeft={chat.costLeft}
            freeTotal={chat.costTotal}
            chatBalance={chat.balance}
            hiddenAdult={hiddenAdult}
            disabled={!configured}
          />
        </div>
      </div>

      <div className="flex">
        {/* Сайдбар «Мои чаты» (как в ChatGPT) — всегда виден, чтобы «+» был доступен с пустым списком */}
        <aside className="hidden sm:block w-56 shrink-0 border-r border-white/10 bg-graphite-950/40 p-2 space-y-1 max-h-[26rem] overflow-y-auto">
            <div className="flex items-center justify-between px-1 py-1">
              <span className="text-[10px] uppercase tracking-wider text-graphite-600 font-bold">
                {t.chat.chatsList}
              </span>
              <button
                onClick={startNewChat}
                className="p-1 rounded text-graphite-400 hover:text-white hover:bg-white/5"
                title={t.chat.newChat}
              >
                <Plus size={14} />
              </button>
            </div>
            {chatList.length === 0 && (
              <div className="px-2 py-1.5 text-xs text-graphite-600 italic">—</div>
            )}
            {chatList.map((c) => {
              const active = c.key === convKey;
              return (
                <div
                  key={c.key}
                  className={`group rounded-lg transition-colors ${
                    active ? 'bg-yume-500/10' : 'hover:bg-white/5'
                  }`}
                >
                  {renamingKey === c.key ? (
                    <div className="flex items-center gap-1 p-1.5">
                      <input
                        value={renameText}
                        onChange={(e) => setRenameText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && renameText.trim()) {
                            renameConversation(c.key, renameText);
                            setRenamingKey(null);
                            refreshList();
                          }
                          if (e.key === 'Escape') setRenamingKey(null);
                        }}
                        autoFocus
                        className="flex-1 min-w-0 rounded bg-graphite-900 border border-white/10 px-2 py-1 text-xs text-white focus:outline-none"
                      />
                      <button
                        onClick={() => {
                          if (renameText.trim()) {
                            renameConversation(c.key, renameText);
                            setRenamingKey(null);
                            refreshList();
                          }
                        }}
                        className="p-1 rounded text-yume-300 hover:bg-white/5"
              title={t.chat.saveRename}
                      >
                        <Check size={12} />
                      </button>
                      <button
                        onClick={() => setRenamingKey(null)}
                        className="p-1 rounded text-graphite-500 hover:bg-white/5"
                      >
                        <X size={12} />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1 px-2 py-1.5">
                      <button
                        onClick={() => switchTo(c.key)}
                        className="flex-1 min-w-0 text-left"
                      >
                        <span
                          className={`block text-xs truncate ${active ? 'text-yume-100 font-medium' : 'text-graphite-300'}`}
                        >
                          {titleOf(c)}
                        </span>
                        {active && (
                          <span className="block text-[10px] text-yume-300/70">{c.count} 💬</span>
                        )}
                      </button>
                      <button
                        onClick={() => {
                          setRenamingKey(c.key);
                          setRenameText(c.title || c.lastMessage.slice(0, 30));
                        }}
                        className="opacity-0 group-hover:opacity-100 p-1 rounded text-graphite-500 hover:text-white hover:bg-white/5 transition-opacity"
                        title={t.chat.renameChat}
                      >
                        <Pencil size={12} />
                      </button>
                      <button
                        onClick={() => setConfirmDeleteKey(c.key)}
                        className="opacity-0 group-hover:opacity-100 p-1 rounded text-graphite-500 hover:text-red-400 hover:bg-white/5 transition-opacity"
                        title={t.chat.deleteChat}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </aside>

        {/* Лента сообщений */}
        <div className="flex-1 min-w-0">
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

          <div className="p-4 border-t border-white/10 flex items-end gap-2">
            <textarea
              ref={inputRef}
              rows={1}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                if (convKey) saveDraft(convKey, e.target.value); // черновик своего чата
              }}
              onKeyDown={(e) => {
                // Enter — отправить, Shift+Enter — перенос строки.
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void send();
                }
              }}
              placeholder={t.chat.placeholder}
              disabled={!configured}
              className="flex-1 min-w-0 resize-none max-h-40 rounded-xl bg-graphite-800/60 border border-white/10 px-4 py-2.5 text-sm leading-relaxed text-white placeholder:text-graphite-500 focus:outline-none focus:border-yume-400/40 disabled:opacity-50"
            />
            <button
              onClick={send}
              disabled={thinking || !configured}
              className="btn-primary shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
              title={
                chat.costLeft > 0 || chat.balance > 0
                  ? t.chat.freeRepliesLine(
                      perMessageKopecks,
                      chat.costLeft,
                      chat.costTotal,
                      chat.balance,
                    )
                  : t.chat.quotaRenews
              }
            >
              <Send size={16} />
            </button>
          </div>
          <div className="px-4 pb-3 flex items-center justify-between gap-2">
            <span className="text-[11px] text-graphite-600">{t.chat.systemHint}</span>
            {messages.length > 0 && (
              <button
                onClick={() => setConfirmDeleteKey(convKey)}
                className="text-[11px] text-graphite-500 hover:text-red-300 whitespace-nowrap"
                title={t.chat.deleteChat}
              >
                {t.chat.clearChat}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Модал удаления активного чата (кнопка под вводом или из сайдбара) */}
      {confirmDeleteKey && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm card p-6">
            <p className="text-graphite-200 mb-4">{t.chat.clearChatConfirm}</p>
            <div className="flex gap-3">
              <button
                onClick={() => setConfirmDeleteKey(null)}
                className="btn-outline flex-1"
              >
                {t.chat.clearChatNo}
              </button>
              <button
                onClick={() => removeChat(confirmDeleteKey)}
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
