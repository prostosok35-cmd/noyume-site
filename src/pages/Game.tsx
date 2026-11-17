import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Coins,
  Gamepad2,
  Loader2,
  Lock,
  MessageCircle,
  Sparkles,
  Trophy,
  Zap,
} from 'lucide-react';
import SmartImage from '@/components/SmartImage';
import Arcade from '@/components/game/Arcade';
import { useYume } from '@/context/YumeContext';
import { useRouter } from '@/router/Router';
import { mediaUrl } from '@/utils/media';
import {
  GameApiError,
  buyBoost,
  loadGameState,
  tapPoints,
  unlockLook,
  type GameBoost,
  type GameCharacter,
  type GameLook,
  type GameState,
} from '@/services/gameApi';

/**
 * Игра-коллекция (как казуальные кликеры на Яндекс.Играх, только по мирам).
 *
 * Цикл: тап по персонажу → очки → покупка образа → образ остаётся в коллекции.
 * Персонажи и миры — те же, что в чате: чат-персонаж привязан к миру, а его
 * образы открываются здесь, поэтому после игры можно сразу продолжить диалог.
 *
 * Раскладка по правилам жанра: ресурсы сверху, арт в центре, главное действие
 * внизу (зона большого пальца). Одна главная кнопка на экран.
 */

const RARITY_RING: Record<number, string> = {
  1: 'ring-white/10',
  2: 'ring-yume-400/50',
  3: 'ring-amber-300/70',
};

const RARITY_TEXT: Record<number, string> = {
  1: 'text-graphite-300',
  2: 'text-yume-300',
  3: 'text-amber-300',
};

function fmt(n: number): string {
  return new Intl.NumberFormat('ru-RU').format(Math.max(0, Math.floor(n)));
}

function lookArt(look: GameLook, character?: GameCharacter): string {
  return mediaUrl(look.art_url || character?.avatar_url || '');
}

export default function Game() {
  const { balance, refresh } = useYume();
  const { navigate } = useRouter();

  const [data, setData] = useState<GameState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [tab, setTab] = useState<'play' | 'collection' | 'arcade'>('play');
  const [worldId, setWorldId] = useState<string>('');
  const [charId, setCharId] = useState<string>('');

  /** Подтверждённые сервером очки и ещё не отправленные тапы. */
  const [points, setPoints] = useState(0);
  const [pending, setPending] = useState(0);
  const [multiplier, setMultiplier] = useState(1);
  const [boostLevel, setBoostLevel] = useState(0);
  const [unlocked, setUnlocked] = useState<Set<string>>(new Set());

  const [busyLook, setBusyLook] = useState<string | null>(null);
  const [busyBoost, setBusyBoost] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [bumpKey, setBumpKey] = useState(0);

  const pendingRef = useRef(0);
  const flushTimer = useRef<number | null>(null);

  const applyState = useCallback((s: GameState) => {
    setData(s);
    setPoints(s.points);
    setMultiplier(s.multiplier);
    setBoostLevel(s.boostLevel);
    setUnlocked(new Set(s.unlocked));
    setPending(0);
    pendingRef.current = 0;
  }, []);

  const reload = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      applyState(await loadGameState());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить игру');
    } finally {
      setLoading(false);
    }
  }, [applyState]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(id);
  }, [toast]);

  useEffect(
    () => () => {
      if (flushTimer.current) window.clearTimeout(flushTimer.current);
    },
    [],
  );

  /** Пачка тапов уходит на сервер раз в 600 мс — по одному в сеть не ходим. */
  const flush = useCallback(async () => {
    flushTimer.current = null;
    const count = pendingRef.current;
    pendingRef.current = 0;
    if (count === 0) return;

    try {
      const out = await tapPoints(count);
      setPoints(out.points);
      setMultiplier(out.multiplier);
      setBoostLevel(out.boostLevel);
      setPending((p) => Math.max(0, p - count));
    } catch {
      // Очки не начислились — убираем их из показа, чтобы не врать.
      setPending((p) => Math.max(0, p - count));
      setToast('Связь с игрой потерялась — попробуй ещё раз');
    }
  }, []);

  const tap = useCallback(() => {
    if (!data) return;
    pendingRef.current += 1;
    setPending((p) => p + 1);
    setBumpKey((k) => k + 1);
    if (!flushTimer.current) {
      flushTimer.current = window.setTimeout(() => void flush(), 600);
    }
  }, [data, flush]);

  /** Очки мини-игры: один серверный вызов, максимум 25 за забег. */
  const awardMini = useCallback(async (hits: number) => {
    const count = Math.max(0, Math.min(25, Math.floor(hits)));
    if (count === 0) return;
    try {
      const out = await tapPoints(count);
      setPoints(out.points);
      setMultiplier(out.multiplier);
      setBoostLevel(out.boostLevel);
      setToast(`Мини-игра: +${count} очков`);
    } catch {
      setToast('Мини-игра: очки не начислились, попробуй ещё');
    }
  }, []);

  const worldCharacters = useMemo(() => {
    if (!data) return [] as GameCharacter[];
    return data.characters.filter((c) => (c.world_id ?? '') === worldId);
  }, [data, worldId]);

  const character = useMemo(
    () => worldCharacters.find((c) => c.id === charId) ?? worldCharacters[0],
    [worldCharacters, charId],
  );

  const looks = useMemo(() => {
    if (!data || !character) return [] as GameLook[];
    return data.looks
      .filter((l) => l.character_id === character.id)
      .sort((a, b) => a.price - b.price || a.sort_order - b.sort_order);
  }, [data, character]);

  const nextLook = useMemo(() => looks.find((l) => !unlocked.has(l.id)), [looks, unlocked]);
  const displayed = points + pending * multiplier;
  const progress = nextLook ? Math.min(1, displayed / Math.max(1, nextLook.price)) : 1;

  // Мир по умолчанию — первый, в котором вообще есть персонажи.
  useEffect(() => {
    if (!data || worldId) return;
    const firstWithChars =
      data.worlds.find((w) => data.characters.some((c) => c.world_id === w.id)) ?? data.worlds[0];
    if (firstWithChars) setWorldId(firstWithChars.id);
  }, [data, worldId]);

  useEffect(() => {
    if (!worldCharacters.length) {
      if (charId) setCharId('');
      return;
    }
    if (!worldCharacters.some((c) => c.id === charId)) setCharId(worldCharacters[0].id);
  }, [worldCharacters, charId]);

  const openLook = async (look: GameLook) => {
    if (unlocked.has(look.id) || displayed < look.price || busyLook) return;
    setBusyLook(look.id);
    try {
      const out = await unlockLook(look.id);
      setPoints(out.points);
      setPending(0);
      pendingRef.current = 0;
      setUnlocked((prev) => new Set(prev).add(look.id));
      setToast(`Новый образ: «${look.title}»`);
    } catch (err) {
      if (err instanceof GameApiError && err.status === 409) {
        setPoints(Number(err.payload.points) || 0);
        setToast('Не хватает очков');
      } else {
        setToast('Не удалось открыть образ');
      }
    } finally {
      setBusyLook(null);
    }
  };

  const takeBoost = async (boost: GameBoost) => {
    if (boostLevel >= boost.level || busyBoost) return;
    if (boostLevel !== boost.level - 1) {
      setToast('Сначала купи предыдущий бустер');
      return;
    }
    if (balance < boost.costY) {
      setToast(`Нужно ${boost.costY} Y — пополни баланс`);
      return;
    }

    setBusyBoost(boost.level);
    try {
      const out = await buyBoost(boost.level);
      setBoostLevel(out.boostLevel);
      setMultiplier(out.multiplier);
      setToast(`Бустер активен: ×${out.multiplier}`);
    } catch (e) {
      if (e instanceof GameApiError && e.status === 402) {
        const need = Number(e.payload.need) || 0;
        setToast(need > 0 ? `Нужно ${need} Y — пополни баланс` : 'Не хватает Y');
      } else {
        setToast('Бустер не активировался — Y не списаны');
      }
    } finally {
      setBusyBoost(null);
      // game-api списывает Y на сервере и возвращает их при сбое; баланс
      // в шапке подтягиваем после любой попытки.
      void refresh();
    }
  };

  if (loading) {
    return (
      <div className="relative z-10 px-4 pt-28 pb-16 max-w-6xl mx-auto">
        <div className="card p-10 flex items-center justify-center gap-3 text-graphite-300">
          <Loader2 size={18} className="animate-spin" />
          Загружаем игру…
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="relative z-10 px-4 pt-28 pb-16 max-w-3xl mx-auto">
        <div className="card p-8 text-center">
          <p className="text-white font-medium">{error}</p>
          <p className="mt-2 text-sm text-graphite-400">
            Игра ходит в game-api: проверь, что функция задеплоена и миграция применена.
          </p>
          <button onClick={() => void reload()} className="btn-primary mt-5">
            Попробовать снова
          </button>
        </div>
      </div>
    );
  }

  if (!data) return null;
  const noContent = data.characters.length === 0;

  return (
    <div className="relative z-10 px-4 sm:px-6 lg:px-8 pt-24 pb-16">
      <div className="max-w-6xl mx-auto">
        {/* HUD: заголовок и ресурсы */}
        <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
          <div>
            <h1 className="font-display text-3xl md:text-4xl font-bold text-white">Игра</h1>
            <p className="mt-1 text-sm text-graphite-400">
              Тапай, копи очки, открывай образы. Персонажи здесь те же, что и в чате.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span
              className="inline-flex items-center gap-2 rounded-full border border-yume-400/25 bg-yume-500/10 px-4 py-2"
              title="Очки за тапы"
            >
              <Sparkles size={15} className="text-yume-300" />
              <span className="font-display text-lg font-bold text-white tabular-nums">
                {fmt(displayed)}
              </span>
            </span>
            <span
              className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 py-2 text-sm text-graphite-200"
              title="Множитель очков за тап"
            >
              <Zap size={14} className="text-amber-300" />×{multiplier}
            </span>
          </div>
        </div>

        {/* Переключатель разделов */}
        <div className="inline-flex rounded-full border border-white/10 bg-white/[0.03] p-1 mb-6">
          {(
            [
              { id: 'play', label: 'Играть', icon: Sparkles },
              { id: 'arcade', label: 'Мини-игры', icon: Gamepad2 },
              { id: 'collection', label: 'Коллекция', icon: Trophy },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-medium transition-colors ${
                tab === item.id
                  ? 'bg-yume-500/20 text-white'
                  : 'text-graphite-400 hover:text-white'
              }`}
            >
              <item.icon size={14} />
              {item.label}
            </button>
          ))}
        </div>

        {noContent ? (
          <div className="card p-10 text-center">
            <Sparkles size={22} className="mx-auto text-graphite-500" />
            <p className="mt-3 text-white font-medium">Контент игры пока пуст</p>
            <p className="mt-1 text-sm text-graphite-400">
              Добавь чат-персонажа и его образы — игра подхватит их автоматически.
            </p>
          </div>
        ) : tab === 'play' ? (
          <>
            {/* Миры */}
            <div className="flex gap-2 overflow-x-auto pb-1 mb-4 -mx-1 px-1">
              {data.worlds.map((w) => {
                const count = data.characters.filter((c) => c.world_id === w.id).length;
                const active = w.id === worldId;
                return (
                  <button
                    key={w.id}
                    onClick={() => setWorldId(w.id)}
                    disabled={count === 0}
                    className={`shrink-0 rounded-full border px-4 py-2 text-sm transition-colors disabled:opacity-35 ${
                      active
                        ? 'border-yume-400/50 bg-yume-500/15 text-white'
                        : 'border-white/10 bg-white/[0.02] text-graphite-300 hover:text-white'
                    }`}
                  >
                    {w.name}
                    <span className="ml-2 text-xs text-graphite-500">{count}</span>
                  </button>
                );
              })}
            </div>

            {/* Персонажи мира */}
            {worldCharacters.length > 1 && (
              <div className="flex gap-3 overflow-x-auto pb-2 mb-6">
                {worldCharacters.map((c) => {
                  const active = character?.id === c.id;
                  const total = data.looks.filter((l) => l.character_id === c.id).length;
                  const own = data.looks.filter(
                    (l) => l.character_id === c.id && unlocked.has(l.id),
                  ).length;
                  return (
                    <button
                      key={c.id}
                      onClick={() => setCharId(c.id)}
                      className={`shrink-0 w-16 text-center group ${active ? '' : 'opacity-70 hover:opacity-100'}`}
                      title={`${c.name} · образы ${own}/${total}`}
                    >
                      <span
                        className={`block h-16 w-16 rounded-2xl overflow-hidden border ${
                          active ? 'border-yume-400/60' : 'border-white/10'
                        }`}
                      >
                        <SmartImage
                          src={mediaUrl(c.avatar_url ?? '')}
                          alt={c.name}
                          fallbackLabel={c.name}
                          className="h-full w-full object-cover"
                        />
                      </span>
                      <span className="mt-1 block text-[11px] text-graphite-400 truncate">
                        {own}/{total}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="grid lg:grid-cols-[1.35fr_1fr] gap-6">
              {/* Игровое поле: арт + главное действие */}
              <div className="card overflow-hidden">
                <button
                  onClick={tap}
                  className="relative block w-full aspect-[4/5] sm:aspect-[16/11] bg-graphite-900 group"
                  aria-label="Тапнуть по персонажу и получить очки"
                >
                  <SmartImage
                    src={lookArt(
                      looks.find((l) => unlocked.has(l.id)) ?? looks[0] ?? ({} as GameLook),
                      character,
                    )}
                    alt={character?.name ?? 'Персонаж'}
                    fallbackLabel={character?.name ?? 'NoYume'}
                    className="h-full w-full object-cover transition-transform duration-300 group-active:scale-[0.99]"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-graphite-950/90 via-graphite-950/10 to-transparent" />

                  {/* Всплывающее «+N» на тапе */}
                  <span
                    key={bumpKey}
                    className={`tap-pop pointer-events-none absolute left-1/2 top-1/3 -translate-x-1/2 font-display text-3xl font-bold text-yume-200 ${
                      bumpKey === 0 ? 'opacity-0' : ''
                    }`}
                  >
                    +{multiplier}
                  </span>

                  <div className="absolute bottom-0 left-0 right-0 p-5 text-left">
                    <h2 className="font-display text-2xl font-bold text-white">
                      {character?.name}
                    </h2>
                    {character?.tagline && (
                      <p className="text-sm text-yume-100/80 line-clamp-1">{character.tagline}</p>
                    )}

                    {/* Прогресс до следующего образа */}
                    <div className="mt-4">
                      <div className="flex items-center justify-between text-xs text-graphite-300">
                        <span>
                          {nextLook
                            ? `До образа «${nextLook.title}»`
                            : 'Все образы этого персонажа открыты'}
                        </span>
                        {nextLook && (
                          <span className="tabular-nums">
                            {fmt(Math.min(displayed, nextLook.price))} / {fmt(nextLook.price)}
                          </span>
                        )}
                      </div>
                      <div className="mt-1.5 h-2 rounded-full bg-white/10 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-yume-500 to-yume-300 transition-all duration-300"
                          style={{ width: `${Math.round(progress * 100)}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </button>

                <div className="p-4 border-t border-white/5">
                  <button
                    onClick={tap}
                    className="btn-primary w-full h-16 text-base font-display font-bold tracking-wide"
                  >
                    <Sparkles size={18} />
                    Прикоснуться · +{multiplier}
                  </button>
                  <div className="mt-3 flex items-center justify-between gap-3">
                    <button
                      onClick={() => navigate('chat')}
                      className="btn-outline text-xs py-2 px-3"
                    >
                      <MessageCircle size={13} />
                      Поговорить в чате
                    </button>
                    <span className="text-[11px] text-graphite-500">
                      Очки копятся за тапы, Y нужен только на бустеры
                    </span>
                  </div>
                </div>
              </div>

              {/* Образы + бустеры */}
              <div className="space-y-4">
                <div className="card p-4">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="font-display font-bold text-white">Образы</h3>
                    <span className="text-xs text-graphite-400 tabular-nums">
                      {looks.filter((l) => unlocked.has(l.id)).length} / {looks.length}
                    </span>
                  </div>

                  {looks.length === 0 ? (
                    <p className="text-sm text-graphite-400">
                      У этого персонажа пока нет образов.
                    </p>
                  ) : (
                    <div className="grid grid-cols-3 gap-2">
                      {looks.map((look) => {
                        const own = unlocked.has(look.id);
                        const affordable = displayed >= look.price;
                        return (
                          <button
                            key={look.id}
                            onClick={() => void openLook(look)}
                            disabled={own || !affordable || busyLook === look.id}
                            className={`relative aspect-[3/4] rounded-xl overflow-hidden ring-1 ${
                              RARITY_RING[look.rarity] ?? RARITY_RING[1]
                            } ${own ? '' : 'grayscale-[0.7] brightness-75'} disabled:cursor-default`}
                            title={own ? look.title : `${look.title} · ${fmt(look.price)} очков`}
                          >
                            <SmartImage
                              src={lookArt(look, character)}
                              alt={look.title}
                              fallbackLabel={look.title}
                              className="h-full w-full object-cover"
                            />
                            <div className="absolute inset-0 bg-gradient-to-t from-graphite-950/90 to-transparent" />
                            {own ? (
                              <span className="absolute bottom-1 left-1 right-1 text-[10px] text-yume-200 truncate">
                                {look.title}
                              </span>
                            ) : (
                              <span className="absolute inset-x-0 bottom-0 p-1.5 flex flex-col items-center gap-0.5">
                                <Lock size={12} className={RARITY_TEXT[look.rarity]} />
                                <span
                                  className={`text-[11px] font-semibold tabular-nums ${
                                    affordable ? 'text-white' : 'text-graphite-400'
                                  }`}
                                >
                                  {busyLook === look.id ? '…' : fmt(look.price)}
                                </span>
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="card p-4">
                  <h3 className="font-display font-bold text-white flex items-center gap-1.5">
                    <Zap size={15} className="text-amber-300" />
                    Бустеры
                  </h3>
                  <p className="text-xs text-graphite-500 mt-1">
                    Очки за тап растут сразу и навсегда. Покупаются по порядку.
                  </p>
                  <div className="mt-3 space-y-2">
                    {data.boosts.map((boost) => {
                      const own = boostLevel >= boost.level;
                      const next = boostLevel === boost.level - 1;
                      return (
                        <button
                          key={boost.level}
                          onClick={() => void takeBoost(boost)}
                          disabled={own || !next || busyBoost !== null}
                          className={`w-full flex items-center justify-between rounded-xl border px-3 py-2.5 text-sm transition-colors ${
                            own
                              ? 'border-yume-400/30 bg-yume-500/10 text-yume-200'
                              : next
                                ? 'border-white/15 bg-white/[0.04] text-white hover:border-yume-400/40'
                                : 'border-white/5 bg-white/[0.01] text-graphite-500'
                          }`}
                        >
                          <span className="inline-flex items-center gap-2">
                            {busyBoost === boost.level ? (
                              <Loader2 size={14} className="animate-spin" />
                            ) : (
                              <Zap size={14} />
                            )}
                            Доход {boost.label}
                          </span>
                          <span className="tabular-nums">
                            {own ? 'куплено' : `${boost.costY} Y`}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <p className="mt-2 text-[11px] text-graphite-500">
                    Баланс: {fmt(balance)} Y
                  </p>
                </div>
              </div>
            </div>
          </>
        ) : tab === 'arcade' ? (
          <Arcade
            character={character}
            multiplier={multiplier}
            onAward={awardMini}
            onBack={() => setTab('play')}
          />
        ) : (
          <Collection
            data={data}
            unlocked={unlocked}
            onPick={(c) => {
              setWorldId(c.world_id ?? '');
              setCharId(c.id);
              setTab('play');
            }}
          />
        )}
      </div>

      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 rounded-full border border-white/10 bg-graphite-950/95 px-5 py-2.5 text-sm text-white shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
}

/** Коллекция: персонажи полками, образы — предметы на полке. */
function Collection({
  data,
  unlocked,
  onPick,
}: {
  data: GameState;
  unlocked: Set<string>;
  onPick: (c: GameCharacter) => void;
}) {
  const grouped = data.characters
    .map((c) => ({
      character: c,
      looks: data.looks.filter((l) => l.character_id === c.id),
    }))
    .filter((g) => g.looks.length > 0);

  const totalLooks = grouped.reduce((sum, g) => sum + g.looks.length, 0);
  const ownLooks = grouped.reduce(
    (sum, g) => sum + g.looks.filter((l) => unlocked.has(l.id)).length,
    0,
  );

  if (grouped.length === 0) {
    return (
      <div className="card p-10 text-center">
        <Trophy size={22} className="mx-auto text-graphite-500" />
        <p className="mt-3 text-white font-medium">Коллекция пока пуста</p>
        <p className="mt-1 text-sm text-graphite-400">Открой первый образ на вкладке «Играть».</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="card p-4 flex items-center justify-between">
        <span className="text-sm text-graphite-300">Собрано образов</span>
        <span className="font-display text-xl font-bold text-white tabular-nums">
          {ownLooks} / {totalLooks}
        </span>
      </div>

      {grouped.map(({ character, looks }) => {
        const own = looks.filter((l) => unlocked.has(l.id)).length;
        return (
          <div key={character.id} className="card p-4">
            <div className="flex items-center gap-3 mb-3">
              <span className="h-11 w-11 rounded-xl overflow-hidden border border-white/10 shrink-0">
                <SmartImage
                  src={mediaUrl(character.avatar_url ?? '')}
                  alt={character.name}
                  fallbackLabel={character.name}
                  className="h-full w-full object-cover"
                />
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-white truncate">{character.name}</p>
                <p className="text-xs text-graphite-500 tabular-nums">
                  образы {own} / {looks.length}
                </p>
              </div>
              <button
                onClick={() => onPick(character)}
                className="btn-outline text-xs py-2 px-3 shrink-0"
              >
                Играть
                <ArrowRight size={12} />
              </button>
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
              {looks.map((look) => {
                const has = unlocked.has(look.id);
                return (
                  <div
                    key={look.id}
                    className={`relative aspect-[3/4] rounded-xl overflow-hidden ring-1 ${
                      has ? RARITY_RING[look.rarity] ?? RARITY_RING[1] : 'ring-white/5'
                    } ${has ? '' : 'brightness-[0.45] grayscale'}`}
                    title={has ? look.title : `Не открыт · ${fmt(look.price)} очков`}
                  >
                    <SmartImage
                      src={lookArt(look, character)}
                      alt={look.title}
                      fallbackLabel={has ? look.title : '???'}
                      className="h-full w-full object-cover"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-graphite-950/85 to-transparent" />
                    <span className="absolute inset-x-0 bottom-0 p-1.5 text-[10px] text-center truncate">
                      {has ? (
                        <span className="text-yume-200">{look.title}</span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-graphite-400">
                          <Lock size={10} />
                          {fmt(look.price)}
                        </span>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}

      <p className="text-center text-xs text-graphite-500">
        <Coins size={12} className="inline mr-1" />
        Образы открываются за очки с тапов, бустеры покупаются за Y.
      </p>
    </div>
  );
}
