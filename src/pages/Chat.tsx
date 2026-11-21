import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, RefreshCw, Sparkles } from 'lucide-react';
import { useLang } from '@/context/LanguageContext';
import { useYume } from '@/context/YumeContext';
import { useAdultMode } from '@/context/AdultModeContext';
import { MAX_MESSAGES_PER_CHAT } from '@/services/chatEngine';
import { formatY } from '@/constants/economy';
import {
  chatMessageKopecks,
  fetchChatModels,
  isChatModelAvailable,
  type StudioModel,
} from '@/services/aiModels';
import {
  ChatPaymentError,
  chatCompletion,
  createCharacterConversation,
  deleteConversation,
  getActiveCharKey,
  getChatModel,
  hasCharacterConversations,
  historyAfterSummary,
  isAiConfigured,
  listAllCharacterConversations,
  listCharacterConversations,
  loadConversation,
  maybeCompactConversation,
  saveConversation,
  saveDraft,
  setChatModel,
  switchCharacterConversation,
  type StoredChat,
} from '@/services/aiChat';
import {
  fetchActiveWorlds,
  fetchChatCharacters,
  type ChatCharacterRow,
  type WorldRow,
} from '@/utils/admin';
import { isTransientError, providerErrorMessage } from '@/services/providerErrors';
import { loadWithQuietRetry } from '@/services/silentRetry';
import { RosterCard, RosterEmpty, RosterSkeletonGrid } from '@/components/chat/RosterCard';
import { ProfileView } from '@/components/chat/ProfileView';
import { ConversationView, type ChatThread } from '@/components/chat/ConversationView';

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
  const { balance, plan, chat, claim, claimBonus, refresh } = useYume();
  const { adult } = useAdultMode();

  const configured = isAiConfigured();

  const [characters, setCharacters] = useState<ChatCharacterRow[]>([]);
  /** Ошибка загрузки ростера: показываем честный экран с «Попробовать снова»
   * (перенос из AnyChars: пустой список ≠ «пусто у новичка»). */
  const [rosterError, setRosterError] = useState(false);
  const [rosterLoading, setRosterLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>('all');
  /** Мир/фандом персонажа: anime, Genshin, Zenless Zone Zero… */
  const [worldFilter, setWorldFilter] = useState<string>('all');
  const [worlds, setWorlds] = useState<WorldRow[]>([]);
  const [view, setView] = useState<View>({ kind: 'roster' });

  // Смена экрана (лента → профиль → диалог) начинается сверху: иначе после
  // длинного профиля диалог открывался прокрученным и шапка была за кадром.
  useEffect(() => {
    // instant: в index.css включён плавный скролл, из-за него новый экран
    // открывался с анимацией от прошлой позиции, а не сразу сверху.
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [view]);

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

  // Миры — вторая ось фильтра: SFW/18+ отвечает за контент, мир — за фандом.
  // Ошибку здесь не показываем: без миров чат работает как раньше.
  useEffect(() => {
    if (!configured) return;
    let alive = true;
    fetchActiveWorlds()
      .then((rows) => {
        if (alive) setWorlds(rows);
      })
      .catch(() => {
        /* фильтр миров просто не появится */
      });
    return () => {
      alive = false;
    };
  }, [configured]);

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

  // Тариф сменился или взрослый режим выключился — выбранную модель могло
  // закрыть. Уводим на первую доступную, чтобы в поле не осталась «чужая».
  useEffect(() => {
    if (models.length === 0) return;
    setModelId((cur) => {
      const usable = models.filter((m) => isChatModelAvailable(m, plan, adult));
      const selected = usable.find((m) => m.id === cur);
      if (selected && selected.health_status !== 'down') return cur;
      // Выбранная модель может быть живой по каталогу, но провайдер уже
      // отвечает ошибкой. Уводим на первую здоровую, чтобы первый же
      // отправленный запрос не упал; вручную «мёртвую» всё ещё можно выбрать.
      return (usable.find((m) => m.health_status !== 'down') ?? selected ?? usable[0])?.id ?? '';
    });
  }, [models, plan, adult]);

  /** Приветствие карточки: first_message, иначе первый альтернативный. */
  const greetingFor = (character: ChatCharacterRow): string => {
    const alts = Array.isArray(character.alt_greetings) ? character.alt_greetings : [];
    return (character.first_message?.trim() || alts.filter(Boolean)[0] || '').trim();
  };

  /** Открыть диалог персонажа: активный (легаси-совместимо) или новый. */
  const openConversation = (character: ChatCharacterRow, convKeyArg?: string) => {
    const key = convKeyArg ?? getActiveCharKey(character.id) ?? `c:${character.id}`;
    const stored = loadConversation(key);
    // Первый заход в пустой диалог: здоровается персонаж, а не tagline.
    // Раньше здесь показывался tagline из пустого состояния, хотя в карточке
    // уже есть first_message; новый чат создавал приветствие, а открытый — нет.
    let thread = stored.messages;
    if (thread.length === 0) {
      const greeting = greetingFor(character);
      if (greeting) {
        thread = [msg('assistant', greeting)];
        saveConversation(key, {
          messages: thread,
          modelId: stored.modelId ?? '',
          draft: stored.draft ?? '',
        });
      }
    }
    setConvKey(key);
    setView({ kind: 'conversation', character });
    setMessages(thread);
    setDraft(stored.draft ?? ''); // свой черновик этого диалога
    // Модель диалога вспоминаем, только если провайдер жив: иначе старый
    // выбор тянул бы мёртвую модель обратно после каждой загрузки.
    if (stored.modelId) {
      const remembered = models.find((m) => m.id === stored.modelId);
      if (remembered && remembered.health_status !== 'down') setModelId(remembered.id);
    }
    setError(null);
  };

  /** Новый отдельный диалог с тем же персонажем. */
  const startNewCharConversation = (character: ChatCharacterRow) => {
    const key = createCharacterConversation(character.id);
    // Приветствие карточки (JanitorAI-стиль): первый ход принадлежит персонажу.
    // Берём основное first_message или случайный альтернативный greeting.
    const greeting = greetingFor(character);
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
    // Защита от двойного списания: пока thinkingRef — не отправляем второй раз.
    // Квоту/Y списывает сам ai-proxy перед вызовом провайдера.
    if (thinkingRef.current) return;
    const chatModel = models.find((x) => x.id === modelId);

    const userMsg = msg('user', text);
    setDraft('');
    saveDraft(convKey, ''); // черновик уходит вместе с сообщением
    persist([...messages, userMsg]);
    setThinking(true);
    thinkingRef.current = true;

    /** Один авто-ретрай транзиентных сбоев (AnyChars: «приложение само
     * пробует ещё раз»). Неудачная попытка уже возвращена прокси, повтор —
     * это отдельное списание. */
    // Прокси ищет модель по api_id провайдера, а не по UUID строки в ai_models:
    // с UUID он отвечал 403 «Model is not allowed» и чат не работал вовсе.
    // Если старая часть уже сжата в память — отправляем summary + последние
    // реплики, а не всю историю. Так персонаж помнит сцену, но каждый ход
    // не оплачивает весь текст заново.
    const stored = loadConversation(convKey);
    const outgoing = [...messages, userMsg];
    const historyToSend = historyAfterSummary(outgoing, stored.summaryUpTo);
    const ask = () =>
      chatCompletion(
        historyToSend.map((m) => ({ role: m.role, content: m.content })),
        {
          modelId: chatModel?.api_id ?? modelId,
          provider: chatModel?.provider,
          characterId: character.id,
          summary: stored.summary,
        },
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
      const finished = [...messages, userMsg, msg('assistant', answer)];
      persist(finished);
      maybeCompactConversation(convKey, finished);
    } catch (e) {
      // Неотправленное сообщение возвращается в поле (AnyChars, часть 3):
      // пользовательский текст не теряется, можно сразу доправить и послать заново.
      setDraft(text);
      saveDraft(convKey, text);
      const message = e instanceof Error ? e.message : String(e);
      setError(
        e instanceof ChatPaymentError
          ? t.chat.notEnough(e.need)
          : /not configured|ключ провайдера не настроен/i.test(message)
            ? t.chat.notConnected
            : providerErrorMessage(e, t.chat.unknownError),
      );
    } finally {
      // Прокси уже списал/вернул Y-бюджет — подтягиваем новый кошелёк.
      void refresh();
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

  /** Взрослая модель — только при 18+, платная — только на своём тарифе. */
  const modelAllowed = (m: StudioModel) => isChatModelAvailable(m, plan, adult);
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
    // Сайдбар — как в мессенджере: все диалоги со всеми персонажами, свежие
    // сверху. Текущего персонажа добавляем в карту отдельно: если ростер не
    // догрузился, его собственные чаты всё равно должны быть в списке.
    const characterById = new Map(characters.map((c) => [c.id, c]));
    characterById.set(view.character.id, view.character);
    const threads: ChatThread[] = [];
    for (const meta of listAllCharacterConversations()) {
      const character = characterById.get(meta.charId);
      // Персонажа удалили из каталога — диалог открыть не с кем.
      if (!character) continue;
      // 18+ персонаж без взрослого режима не показываем, как и в ленте.
      if (character.category === 'adult' && !adult && character.id !== view.character.id) continue;
      threads.push({ ...meta, character });
    }
    // Показываем и закрытые тарифом модели: в меню у них замок с названием
    // подписки. 18+ по-прежнему скрыты без взрослого режима.
    const visibleModels = models.filter((m) => m.rating === 'sfw' || adult);
    const selectedModel = models.find((m) => m.id === modelId && modelAllowed(m));
    const perMessageKopecks = selectedModel ? chatMessageKopecks(selectedModel) : 5;
    return (
      <ConversationView
        active={view.character}
        conversations={threads}
        currentKey={convKey}
        onNewChat={() => startNewCharConversation(view.character)}
        onSwitch={(key) => {
          const thread = threads.find((x) => x.key === key);
          if (thread) switchCharConv(thread.character, key);
        }}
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
        chatBudgetLeft={0}
        chatBudgetTotal={0}
        chatBalance={chat.balance}
        chatCostKopecks={perMessageKopecks}
        claim={claim}
        onClaim={claimBonus}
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
  const inWorld = (c: ChatCharacterRow) => worldFilter === 'all' || c.world_id === worldFilter;
  const filtered = characters.filter(
    (c) => (filter === 'all' || c.category === filter) && inWorld(c),
  );
  const worldCount = (id: string) => characters.filter((c) => c.world_id === id).length;
  const isLocked = (c: ChatCharacterRow) => c.category === 'adult' && !adult;
  const worldIsEmpty =
    worldFilter !== 'all' && characters.every((c) => c.world_id !== worldFilter);

  return (
    <div className="relative z-10 h-full overflow-y-auto overscroll-contain bg-graphite-950 px-4 pb-10 pt-24 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto">
        <div className="flex items-start justify-between gap-4 mb-5 reveal">
          <div>
            <h1 className="font-display text-3xl font-bold text-white">{t.chat.title}</h1>
            <p className="mt-1 text-graphite-400">{t.chat.sub}</p>
          </div>
          <div
            className="flex items-center gap-1.5 text-sm font-semibold text-yume-200"
            title={t.chat.freeLimitNote(0, 0, chat.balance)}
          >
            <Sparkles size={14} className="text-yume-400" />
            {formatY(chat.balance)} Y
            <span className="text-graphite-400">· +1 Y/день</span>
          </div>
        </div>

        {/* Фильтры: контент (SFW/18+) и мир персонажа (Anime, Genshin…). */}
        <div className="mb-5 space-y-2.5">
          <div className="scroll-rail flex gap-2 pb-1">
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

          {worlds.length > 0 && (
            <div className="scroll-rail flex items-center gap-1.5 pb-1">
              <span className="mr-1 shrink-0 text-[10px] font-semibold uppercase tracking-wider text-graphite-600">
                {t.chat.filterWorlds}
              </span>
              <button
                onClick={() => setWorldFilter('all')}
                className={`shrink-0 rounded-full border px-3 py-1.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
                  worldFilter === 'all'
                    ? 'border-yume-400/40 bg-yume-500/20 text-yume-100'
                    : 'border-white/10 text-graphite-400 hover:border-white/25 hover:text-white'
                }`}
              >
                {t.chat.allWorlds} · {characters.length}
              </button>
              {worlds.map((world) => (
                <button
                  key={world.id}
                  onClick={() => setWorldFilter(world.id)}
                  className={`shrink-0 rounded-full border px-3 py-1.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
                    worldFilter === world.id
                      ? 'border-yume-400/40 bg-yume-500/20 text-yume-100'
                      : 'border-white/10 text-graphite-400 hover:border-white/25 hover:text-white'
                  }`}
                >
                  {world.name}
                  <span className="ml-1 text-[9px] opacity-60">{worldCount(world.id)}</span>
                </button>
              ))}
            </div>
          )}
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
          <RosterEmpty
            text={
              characters.length === 0
                ? t.chat.emptyRoster
                : worldIsEmpty
                  ? t.chat.worldEmpty
                  : t.chat.emptyFilter
            }
          />
        ) : (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4">
            {filtered.map((c) => (
              <RosterCard
                key={c.id}
                c={c}
                worldName={worlds.find((w) => w.id === c.world_id)?.name}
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
