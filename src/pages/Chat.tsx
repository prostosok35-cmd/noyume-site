import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, RefreshCw, Sparkles } from 'lucide-react';
import { useLang } from '@/context/LanguageContext';
import { useYume } from '@/context/YumeContext';
import { useAdultMode } from '@/context/AdultModeContext';
import { MAX_MESSAGES_PER_CHAT } from '@/services/chatEngine';
import { fetchChatModels, priceForModel, type StudioModel } from '@/services/aiModels';
import { modelCostFor } from '@/constants/modelCosts';
import {
  chatCompletion,
  createCharacterConversation,
  deleteConversation,
  getActiveCharKey,
  getChatModel,
  hasCharacterConversations,
  isAiConfigured,
  listCharacterConversations,
  loadConversation,
  saveConversation,
  saveDraft,
  setChatModel,
  switchCharacterConversation,
  type StoredChat,
} from '@/services/aiChat';
import {
  fetchChatCharacters,
  type ChatCharacterRow,
} from '@/utils/admin';
import { isTransientError, providerErrorMessage } from '@/services/providerErrors';
import { loadWithQuietRetry } from '@/services/silentRetry';
import { RosterCard, RosterEmpty, RosterSkeletonGrid } from '@/components/chat/RosterCard';
import { ProfileView } from '@/components/chat/ProfileView';
import { ConversationView } from '@/components/chat/ConversationView';

function msg(role: 'user' | 'assistant', content: string): StoredChat['messages'][number] {
  return { id: crypto.randomUUID(), role, content, at: new Date().toISOString() };
}

type Filter = 'all' | 'sfw' | 'adult';
type View =
  | { kind: 'roster' }
  | { kind: 'profile'; character: ChatCharacterRow }
  | { kind: 'conversation'; character: ChatCharacterRow };

const FILTERS: { id: Filter; key: 'filterAll' | 'filterSfw' | 'filterAdult' }[] = [
  { id: 'all', key: 'filterAll' },
  { id: 'sfw', key: 'filterSfw' },
  { id: 'adult', key: 'filterAdult' },
];

/**
 * Вкладка «Чат» — обычный раздел наравне с остальными.
 * Три уровня внутри вкладки: лента → профиль → диалог.
 * Экраны живут в src/components/chat/*; здесь только состояние
 * и бизнес-логика (токены, модели, персист диалогов).
 */
export default function Chat() {
  const { t } = useLang();
  const { balance, plan, chat, spendChat, refundChat } = useYume();
  const { adult } = useAdultMode();

  const configured = isAiConfigured();

  const [characters, setCharacters] = useState<ChatCharacterRow[]>([]);
  /** Ошибка загрузки ростера: показываем честный экран с «Попробовать снова»
   * (перенос из AnyChars: пустой список ≠ «пусто у новичка»). */
  const [rosterError, setRosterError] = useState(false);
  const [rosterLoading, setRosterLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>('all');
  const [view, setView] = useState<View>({ kind: 'roster' });
  const [messages, setMessages] = useState<StoredChat['messages']>([]);
  const [convKey, setConvKey] = useState<string>('');
  const [models, setModels] = useState<StudioModel[]>([]);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [modelId, setModelId] = useState<string>(() => getChatModel() ?? '');
  const [draft, setDraft] = useState('');
  const [thinking, setThinking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Тикер: обновить бейджи «есть диалог» на карточках после изменений. */
  const [convTick, setConvTick] = useState(0);
  /** Подтверждение очистки текущего диалога. */
  const [confirmClear, setConfirmClear] = useState(false);
  /** Защита от двойного списания: два клика/Enter+клик внутри одного цикла. */
  const thinkingRef = useRef(false);

  /** Загрузка ростера с честным состоянием ошибки и retry. При сбое — один
   * тихий автоповтор (AnyChars, часть 4): список не сбрасывается, ошибка
   * наружу только если не спас и повтор. */
  const loadRoster = useCallback(() => {
    if (!configured) return;
    let alive = true;
    setRosterLoading(true);
    setRosterError(false);
    loadWithQuietRetry(() => fetchChatCharacters(), 1500)
      .then((rows) => {
        if (!alive) return;
        setCharacters(rows);
      })
      .catch(() => {
        if (alive) setRosterError(true); // не прячем ошибку за «пусто у новичка»
      })
      .finally(() => {
        if (alive) setRosterLoading(false);
      });
    setConvTick((x) => x + 1);
    return () => {
      alive = false;
    };
  }, [configured]);

  useEffect(() => {
    const cleanup = loadRoster();
    return cleanup;
  }, [loadRoster]);

  // Модели — с сервера
  useEffect(() => {
    if (!configured) return;
    let alive = true;
    loadWithQuietRetry(() => fetchChatModels(), 1500)
      .then((list) => {
        if (!alive) return;
        setModels(list);
        if (list.length > 0) {
          setModelId((cur) => {
            if (cur && list.some((m) => m.id === cur)) return cur;
            // Дефолт — самая дешёвая живая SFW-модель (флагман стоит 2 Y).
            const free = list
              .filter((m) => m.rating === 'sfw' && m.health_status !== 'down')
              .sort((a, b) => a.price_y - b.price_y);
            return (free[0] ?? list[0]).id;
          });
        }
      })
      .catch((e) => setModelsError(e instanceof Error ? e.message : 'Ошибка загрузки моделей'));
    return () => {
      alive = false;
    };
  }, [configured]);

  /** Открыть диалог персонажа: активный (легаси-совместимо) или новый. */
  const openConversation = (character: ChatCharacterRow, convKeyArg?: string) => {
    const key = convKeyArg ?? getActiveCharKey(character.id) ?? `c:${character.id}`;
    const stored = loadConversation(key);
    setConvKey(key);
    setView({ kind: 'conversation', character });
    setMessages(stored.messages);
    setDraft(stored.draft ?? ''); // свой черновик этого диалога
    if (stored.modelId && models.some((m) => m.id === stored.modelId)) setModelId(stored.modelId);
    setError(null);
  };

  /** Новый отдельный диалог с тем же персонажем. */
  const startNewCharConversation = (character: ChatCharacterRow) => {
    const key = createCharacterConversation(character.id);
    // Приветствие карточки (JanitorAI-стиль): первый ход принадлежит персонажу.
    // Берём основное first_message или случайный альтернативный greeting.
    const alts = Array.isArray(character.alt_greetings) ? character.alt_greetings : [];
    const greeting =
      (character.first_message?.trim() || alts.filter(Boolean)[0] || '').trim();
    const seeded = greeting ? [msg('assistant', greeting)] : [];
    if (seeded.length > 0) saveConversation(key, { messages: seeded, modelId: '' });
    setConvKey(key);
    setMessages(seeded);
    setDraft(''); // новый тред — пустой черновик
    setConfirmClear(false);
    setError(null);
    setConvTick((x) => x + 1);
    // Оставляем пользователя в диалоге — новый чистый тред уже активен.
    setView({ kind: 'conversation', character });
  };

  /** Переключить диалог этого персонажа (сайдбар). */
  const switchCharConv = (character: ChatCharacterRow, key: string) => {
    switchCharacterConversation(character.id, key);
    openConversation(character, key);
  };



  const persist = (next: StoredChat['messages']) => {
    setMessages(next);
    // Сохраняем свежий черновик: пользователь мог печатать во время ответа.
    // Загружаем из стора текущий draft, чтобы saveConversation не затёр его.
    const current = loadConversation(convKey);
    saveConversation(convKey, {
      messages: next.slice(-MAX_MESSAGES_PER_CHAT),
      modelId,
      draft: current.draft ?? '',
    });
  };

  /** Черновик своего у каждого диалога: пишем в store при каждом изменении
   * поля, читаем при открытии (AnyChars, часть 3). */
  const handleDraft = useCallback(
    (value: string) => {
      setDraft(value);
      saveDraft(convKey, value);
    },
    [convKey],
  );

  /** Полная очистка текущего диалога с персонажем (кнопка «Очистить»). */
  const clearCurrentConversation = () => {
    if (!convKey || view.kind !== 'conversation') return;
    const character = view.character;
    deleteConversation(convKey);
    // Переключаемся на оставшийся диалог персонажа, либо создаём новый.
    const rest = listCharacterConversations(character.id).filter((c) => c.key !== convKey);
    if (rest.length > 0) {
      switchCharConv(character, rest[0].key);
    } else {
      startNewCharConversation(character);
    }
    setConvTick((x) => x + 1);
    setConfirmClear(false);
    setError(null);
  };

  const send = async () => {
    const text = draft.trim();
    // Пустая строка и строка из одних пробелов не отправляются (AnyChars, часть 3).
    if (!text) {
      setError(t.chat.inputEmpty);
      return;
    }
    if (!modelId || !activeAllowed()) {
      setError(t.chat.notConnected);
      return;
    }
    setError(null);

    // send() доступен только из диалога с персонажем
    const character = view.kind === 'conversation' ? view.character : null;
    if (!character) return;
    // Защита от двойного списания: пока thinkingRef — не списываем второй раз
    if (thinkingRef.current) return;
    // Дневной бесплатный лимит тарифа, затем Y за сообщение сверх него
    // (по цене выбранной модели — она же видна в меню).
    const chatModel = models.find((x) => x.id === modelId);
    const paid = spendChat(chatModel?.price_y, chatModel ? modelCostFor(chatModel)?.usd ?? null : null);
    if (!paid.ok) {
      setError(t.chat.notEnough(paid.need));
      return;
    }

    const userMsg = msg('user', text);
    setDraft('');
    saveDraft(convKey, ''); // черновик уходит вместе с сообщением
    persist([...messages, userMsg]);
    setThinking(true);
    thinkingRef.current = true;

    /** Один авто-ретрай транзиентных сбоев (AnyChars: «приложение само
     * пробует ещё раз»). Токен списан один раз — повтор бесплатен. */
    // Прокси ищет модель по api_id провайдера, а не по UUID строки в ai_models:
    // с UUID он отвечал 403 «Model is not allowed» и чат не работал вовсе.
    const ask = () =>
      chatCompletion(
        [...messages, userMsg].map((m) => ({ role: m.role, content: m.content })),
        { modelId: chatModel?.api_id ?? modelId, characterId: character.id },
      );

    try {
      let answer: string;
      try {
        answer = await ask();
      } catch (firstError) {
        const firstMsg = firstError instanceof Error ? firstError.message : String(firstError);
        if (!isTransientError(firstMsg)) throw firstError;
        // Транзиентный сбой: короткая пауза и одна повторная попытка.
        await new Promise((r) => setTimeout(r, 1200));
        answer = await ask();
      }
      persist([...messages, userMsg, msg('assistant', answer)]);
    } catch (e) {
      refundChat(paid);
      // Неотправленное сообщение возвращается в поле (AnyChars, часть 3):
      // пользовательский текст не теряется, можно сразу доправить и послать заново.
      setDraft(text);
      saveDraft(convKey, text);
      setError(providerErrorMessage(e, t.chat.unknownError));
    } finally {
      setThinking(false);
      thinkingRef.current = false;
    }
  };

  const pickModel = (id: string) => {
    setModelId(id);
    setChatModel(id);
    // Merge-сохранение: не трогаем свежий draft из стора.
    const current = loadConversation(convKey);
    saveConversation(
      convKey,
      {
        messages: messages.slice(-MAX_MESSAGES_PER_CHAT),
        modelId: id,
        draft: current.draft ?? draft,
      },
    );
  };

  /** Взрослая модель доступна только при включённом режиме 18+. */
  const modelAllowed = (m: StudioModel) => m.rating === 'sfw' || adult;
  const activeAllowed = () => {
    const m = models.find((x) => x.id === modelId);
    return !m || modelAllowed(m);
  };

  // ── Роутинг внутри вкладки ────────────────────────────────────────────
  if (view.kind === 'profile') {
    return (
      <ProfileView
        character={view.character}
        onBack={() => setView({ kind: 'roster' })}
        onOpenChat={() => openConversation(view.character)}
      />
    );
  }

  if (view.kind === 'conversation') {
    const visibleModels = models.filter(modelAllowed);
    const selectedModel = models.find((m) => m.id === modelId);
    const messageCost = selectedModel ? priceForModel(selectedModel, plan) : chat.costY;
    return (
      <ConversationView
        active={view.character}
        conversations={listCharacterConversations(view.character.id)}
        currentKey={convKey}
        onNewChat={() => startNewCharConversation(view.character)}
        onSwitch={(key) => switchCharConv(view.character, key)}
        onErrorDismiss={() => setError(null)}
        messages={messages}
        thinking={thinking}
        error={error}
        draft={draft}
        configured={configured}
        balance={balance}
        models={visibleModels}
        modelsError={modelsError}
        hiddenAdult={adult ? 0 : models.filter((m) => m.rating === 'adult').length}
        modelId={activeAllowed() ? modelId : ''}
        plan={plan}
        chatFreeLeft={chat.freeLeft}
        chatFreeTotal={chat.freeTotal}
        chatCostY={messageCost}
        canClear={messages.length > 0 && !thinking}
        onClearRequest={() => setConfirmClear(true)}
        onClearConfirm={clearCurrentConversation}
        clearing={confirmClear}
        onClearCancel={() => setConfirmClear(false)}
        onBack={() => setView({ kind: 'roster' })}
        onDraft={handleDraft}
        onSend={send}
        onModel={pickModel}
      />
    );
  }

  // ── Лента ─────────────────────────────────────────────────────────────
  void convTick; // бейджи «есть диалог» пересчитываются на каждом рендере
  const filtered = characters.filter((c) => filter === 'all' || c.category === filter);
  const isLocked = (c: ChatCharacterRow) => c.category === 'adult' && !adult;

  return (
    <div className="relative z-10 px-4 sm:px-6 lg:px-8 pt-24 pb-16 min-h-screen">
      <div className="max-w-5xl mx-auto">
        <div className="flex items-start justify-between gap-4 mb-5 reveal">
          <div>
            <h1 className="font-display text-3xl font-bold text-white">{t.chat.title}</h1>
            <p className="mt-1 text-graphite-400">{t.chat.sub}</p>
          </div>
          <div className="flex items-center gap-1.5 text-yume-200 text-sm font-semibold">
            <Sparkles size={14} className="text-yume-400" />
            {balance} Y
          </div>
        </div>

        {/* Фильтры */}
        <div className="flex gap-2 mb-5 overflow-x-auto scrollbar-hide">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              onClick={() => setFilter(f.id)}
              className={`px-4 py-2 rounded-full text-sm font-medium whitespace-nowrap transition-all ${
                filter === f.id
                  ? 'bg-white text-graphite-950'
                  : 'border border-white/10 text-graphite-300 hover:text-white hover:border-white/25'
              }`}
            >
              {t.chat[f.key]}
            </button>
          ))}
        </div>

        {/* Ростер: честный экран ошибки с retry + спиннер загрузки (AnyChars) */}
        {rosterError ? (
          <RosterEmpty
            icon={<Loader2 size={26} className="text-red-400" />}
            text={t.chat.rosterError}
            action={
              <button onClick={loadRoster} className="btn-outline inline-flex items-center gap-2 text-sm">
                <RefreshCw size={14} />
                {t.chat.tryAgain}
              </button>
            }
          />
        ) : rosterLoading ? (
          <RosterSkeletonGrid count={4} />
        ) : filtered.length === 0 ? (
          <RosterEmpty text={filter === 'all' ? t.chat.emptyRoster : t.chat.emptyFilter} />
        ) : (
          <div className="grid sm:grid-cols-2 gap-4">
            {filtered.map((c) => (
              <RosterCard
                key={c.id}
                c={c}
                locked={isLocked(c)}
                hasConversation={hasCharacterConversations(c.id)}
                onView={(character) => setView({ kind: 'profile', character })}
              />
            ))}
          </div>
        )}

        <div className="mt-6 text-[11px] text-graphite-600 text-center">{t.chat.systemHint}</div>
      </div>
    </div>
  );
}
