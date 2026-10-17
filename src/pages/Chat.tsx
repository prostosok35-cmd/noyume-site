import { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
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
  getChatModel,
  isAiConfigured,
  loadConversation,
  saveConversation,
  setChatModel,
  type AllowedModel,
  type StoredChat,
} from '@/services/aiChat';
import {
  fetchChatCharacters,
  type ChatCharacterRow,
} from '@/utils/admin';
import { RosterCard, RosterEmpty } from '@/components/chat/RosterCard';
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
  const { balance, spend, refund } = useYume();
  const { adult } = useAdultMode();

  const configured = isAiConfigured();

  const [characters, setCharacters] = useState<ChatCharacterRow[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [view, setView] = useState<View>({ kind: 'roster' });
  const [messages, setMessages] = useState<StoredChat['messages']>([]);
  const [convKey, setConvKey] = useState<string>('');
  const [models, setModels] = useState<AllowedModel[]>([]);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [modelId, setModelId] = useState<string>(() => getChatModel() ?? '');
  const [draft, setDraft] = useState('');
  const [thinking, setThinking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Ростер персонажей — публичное чтение (RLS отдаёт только активных)
  useEffect(() => {
    if (!configured) return;
    let alive = true;
    fetchChatCharacters()
      .then((rows) => {
        if (alive) setCharacters(rows);
      })
      .catch(() => {
        /* без бэкенда ростер просто пуст — empty state ниже */
      });
    return () => {
      alive = false;
    };
  }, [configured]);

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

  const openConversation = (character: ChatCharacterRow) => {
    const key = `c:${character.id}`;
    const stored = loadConversation(key);
    setConvKey(key);
    setView({ kind: 'conversation', character });
    setMessages(stored.messages);
    if (stored.modelId && models.some((m) => m.id === stored.modelId)) setModelId(stored.modelId);
    setError(null);
  };

  const persist = (next: StoredChat['messages']) => {
    setMessages(next);
    saveConversation(convKey, { messages: next.slice(-MAX_MESSAGES_PER_CHAT), modelId });
  };

  const send = async () => {
    const text = draft.trim();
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
    if (!spend(CHAT_MESSAGE_COST_Y, `chat:${character.name}`)) {
      setError(t.chat.notEnough(CHAT_MESSAGE_COST_Y));
      return;
    }

    const userMsg = msg('user', text);
    setDraft('');
    persist([...messages, userMsg]);
    setThinking(true);

    try {
      const answer = await chatCompletion(
        [...messages, userMsg].map((m) => ({ role: m.role, content: m.content })),
        { modelId, characterId: character.id },
      );
      persist([...messages, userMsg, msg('assistant', answer)]);
    } catch (e) {
      refund(CHAT_MESSAGE_COST_Y, 'chat');
      setError(e instanceof Error ? e.message : t.chat.unknownError);
    } finally {
      setThinking(false);
    }
  };

  const pickModel = (id: string) => {
    setModelId(id);
    setChatModel(id);
    saveConversation(convKey, { messages: messages.slice(-MAX_MESSAGES_PER_CHAT), modelId: id });
  };

  /** Взрослая модель доступна только при включённом режиме 18+. */
  const modelAllowed = (m: AllowedModel) => !m.adult || adult;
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
    return (
      <ConversationView
        active={view.character}
        messages={messages}
        thinking={thinking}
        error={error}
        draft={draft}
        configured={configured}
        balance={balance}
        models={visibleModels}
        modelsError={modelsError}
        modelId={activeAllowed() ? modelId : ''}
        onBack={() => setView({ kind: 'roster' })}
        onDraft={setDraft}
        onSend={send}
        onModel={pickModel}
      />
    );
  }

  // ── Лента ─────────────────────────────────────────────────────────────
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

        {/* Ростер */}
        {filtered.length === 0 ? (
          <RosterEmpty text={filter === 'all' ? t.chat.emptyRoster : t.chat.emptyFilter} />
        ) : (
          <div className="grid sm:grid-cols-2 gap-4">
            {filtered.map((c) => (
              <RosterCard
                key={c.id}
                c={c}
                locked={isLocked(c)}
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
