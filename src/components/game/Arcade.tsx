import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Gamepad2,
  Music2,
  Play,
  RotateCcw,
  Sparkles,
  Target,
  Timer,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import SmartImage from '@/components/SmartImage';
import { mediaUrl } from '@/utils/media';
import type { GameCharacter } from '@/services/gameApi';

/**
 * Мини-игры внутри «Игры».
 *
 * Оба режима начисляют очки через game-api (action: tap), а не рисуют их
 * локально: клиент может прислать только число попаданий, сервер сам решает,
 * сколько добавить и применяет бустер. Поэтому максимум за забег — 25.
 *
 * Aim: 30 секунд, цели появляются на персонаже, промах — истёкшая цель.
 * Rhythm: 4 дорожки, ноты падают к линии, D/F/J/K или тап по дорожке.
 * Музыка синтезируется WebAudio (чиптюн-луп), внешних аудиофайлов нет.
 */

type Mode = 'aim' | 'rhythm';

interface ArcadeProps {
  character?: GameCharacter;
  multiplier: number;
  onAward: (hits: number) => Promise<void>;
  onBack?: () => void;
}

const AIM_SECONDS = 30;
const AIM_TARGET_MS = 1250;
const AIM_MAX_TARGETS = 5;
const MAX_AWARD = 25;

const RHYTHM_STEP_MS = 520;
const RHYTHM_TRAVEL_MS = 2200;
const RHYTHM_SECONDS = 42;
const RHYTHM_NOTE_COUNT = 64;
const LANE_KEYS = ['D', 'F', 'J', 'K'];

interface Target {
  id: number;
  x: number;
  y: number;
  expiresAt: number;
  kind: number;
}

interface Note {
  id: number;
  lane: number;
  hitAt: number;
}

interface RunResult {
  label: string;
  value: string;
  hint: string;
  earned: number;
}

/** Лёгкий чиптюн-луп: бас, арпеджио и хэт. Запускается только по жесту. */
function useChiptune(active: boolean) {
  useEffect(() => {
    if (!active || typeof window === 'undefined') return;
    const AudioCtor = window.AudioContext;
    if (!AudioCtor) return;

    const ctx = new AudioCtor();
    const master = ctx.createGain();
    master.gain.value = 0.045;
    master.connect(ctx.destination);

    const stepDur = 60 / 132 / 2;
    const scale = [0, 3, 5, 7, 10, 12, 15, 12, 10, 7, 5, 3];
    const root = 196; // G3
    const freq = (semi: number) => root * Math.pow(2, semi / 12);
    let step = 0;
    let next = ctx.currentTime + 0.08;

    const tone = (
      at: number,
      hz: number,
      dur: number,
      type: OscillatorType,
      vol: number,
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(hz, at);
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(vol, at + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      osc.connect(gain);
      gain.connect(master);
      osc.start(at);
      osc.stop(at + dur + 0.02);
    };

    const kick = (at: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(120, at);
      osc.frequency.exponentialRampToValueAtTime(45, at + 0.18);
      gain.gain.setValueAtTime(0.32, at);
      gain.gain.exponentialRampToValueAtTime(0.001, at + 0.22);
      osc.connect(gain);
      gain.connect(master);
      osc.start(at);
      osc.stop(at + 0.24);
    };

    const schedule = () => {
      while (next < ctx.currentTime + 0.22) {
        const s = step % 32;
        if (s % 2 === 0) {
          tone(next, freq(scale[(s / 2) % scale.length]) * 2, stepDur * 1.35, 'square', 0.16);
        }
        if (s % 4 === 0) {
          tone(next, freq(scale[(s / 4) % scale.length]) / 2, stepDur * 3, 'triangle', 0.28);
        }
        if (s % 8 === 0) kick(next);
        if (s % 2 === 1) {
          tone(next, 7200, 0.035, 'square', 0.05);
        }
        next += stepDur;
        step += 1;
      }
    };

    schedule();
    const timer = window.setInterval(schedule, 45);
    void ctx.resume().catch(() => undefined);

    return () => {
      window.clearInterval(timer);
      void ctx.close().catch(() => undefined);
    };
  }, [active]);
}

function CharacterBackdrop({ character }: { character?: GameCharacter }) {
  return (
    <>
      {character?.avatar_url ? (
        <SmartImage
          src={mediaUrl(character.avatar_url)}
          alt=""
          className="absolute inset-0 h-full w-full object-cover opacity-35"
        />
      ) : (
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_20%,rgba(124,77,255,0.35),transparent_60%)]" />
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-graphite-950 via-graphite-950/55 to-graphite-950/20" />
    </>
  );
}

function AwardNote({ earned }: { earned: number }) {
  return (
    <p className="text-xs text-graphite-400">
      {earned > 0
        ? `Сервер начислил до ${earned} очков с учётом бустера.`
        : 'За этот забег очков не начислено — попробуй ещё.'}
    </p>
  );
}

function ResultCard({
  result,
  onRetry,
  onMenu,
}: {
  result: RunResult;
  onRetry: () => void;
  onMenu: () => void;
}) {
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-graphite-950/80 p-4 backdrop-blur-sm">
      <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-graphite-900/95 p-5 text-center shadow-2xl">
        <Sparkles size={22} className="mx-auto text-yume-300" />
        <p className="mt-2 text-xs uppercase tracking-wider text-graphite-400">{result.label}</p>
        <p className="mt-1 font-display text-4xl font-bold text-white tabular-nums">{result.value}</p>
        <p className="mt-1 text-sm text-graphite-300">{result.hint}</p>
        <div className="mt-4 rounded-xl border border-yume-400/20 bg-yume-500/10 px-3 py-2 text-sm text-yume-200">
          +{result.earned} очков в игру
        </div>
        <AwardNote earned={result.earned} />
        <div className="mt-4 flex gap-2">
          <button onClick={onRetry} className="btn-primary flex-1 text-sm">
            <RotateCcw size={15} /> Ещё забег
          </button>
          <button onClick={onMenu} className="btn-outline text-sm">
            В меню
          </button>
        </div>
      </div>
    </div>
  );
}

function AimGame({
  character,
  onAward,
  onMenu,
}: {
  character?: GameCharacter;
  onAward: (hits: number) => Promise<void>;
  onMenu: () => void;
}) {
  const [phase, setPhase] = useState<'idle' | 'running' | 'done'>('idle');
  const [targets, setTargets] = useState<Target[]>([]);
  const [timeLeft, setTimeLeft] = useState(AIM_SECONDS);
  const [hits, setHits] = useState(0);
  const [misses, setMisses] = useState(0);
  const [combo, setCombo] = useState(0);
  const [best, setBest] = useState(0);
  const [result, setResult] = useState<RunResult | null>(null);
  const [runId, setRunId] = useState(0);
  const targetsRef = useRef<Target[]>([]);
  const idRef = useRef(0);
  const awardedRef = useRef(false);
  const startedRef = useRef(0);

  useEffect(() => {
    targetsRef.current = targets;
  }, [targets]);

  useEffect(() => {
    if (phase !== 'running') return;
    const started = startedRef.current || performance.now();
    startedRef.current = started;

    const spawn = window.setInterval(() => {
      if (targetsRef.current.length >= AIM_MAX_TARGETS) return;
      const id = (idRef.current += 1);
      const target: Target = {
        id,
        x: 10 + Math.random() * 78,
        y: 14 + Math.random() * 66,
        expiresAt: performance.now() + AIM_TARGET_MS,
        kind: Math.floor(Math.random() * 3),
      };
      // Ref — источник правды для интервалов: состояние может отставать на кадр.
      targetsRef.current = [...targetsRef.current, target];
      setTargets(targetsRef.current);
    }, 520);

    const tick = window.setInterval(() => {
      const now = performance.now();
      const left = Math.max(0, AIM_SECONDS - (now - started) / 1000);
      setTimeLeft(left);

      // Просроченные убираем из ref в том же тике, иначе до следующего рендера
      // они считаются промахами повторно (55 промахов за 30 секунд).
      const alive: Target[] = [];
      let expired = 0;
      for (const t of targetsRef.current) {
        if (t.expiresAt > now) alive.push(t);
        else expired += 1;
      }
      if (expired > 0) {
        targetsRef.current = alive;
        setTargets(alive);
        setMisses((m) => m + expired);
        setCombo(0);
      }
      if (left <= 0) setPhase('done');
    }, 100);

    return () => {
      window.clearInterval(spawn);
      window.clearInterval(tick);
    };
  }, [phase, runId]);

  useEffect(() => {
    setBest((b) => Math.max(b, combo));
  }, [combo]);

  useEffect(() => {
    if (phase !== 'done' || awardedRef.current) return;
    awardedRef.current = true;
    const earned = Math.min(MAX_AWARD, hits);
    setResult({
      label: 'Точность',
      value: `${hits} / ${hits + misses}`,
      hint: `Лучшее комбо: ${best}`,
      earned,
    });
    void onAward(earned);
  }, [phase, hits, misses, best, onAward]);

  const start = () => {
    awardedRef.current = false;
    startedRef.current = performance.now();
    setRunId((id) => id + 1);
    targetsRef.current = [];
    setTargets([]);
    setTimeLeft(AIM_SECONDS);
    setHits(0);
    setMisses(0);
    setCombo(0);
    setBest(0);
    setResult(null);
    setPhase('running');
  };

  const hitTarget = (id: number) => {
    if (phase !== 'running') return;
    // Цель могла уже истечь или быть снята предыдущим тиком.
    if (!targetsRef.current.some((t) => t.id === id)) return;
    targetsRef.current = targetsRef.current.filter((t) => t.id !== id);
    setTargets(targetsRef.current);
    setHits((h) => h + 1);
    setCombo((c) => c + 1);
  };

  const missTarget = () => {
    if (phase !== 'running') return;
    setCombo(0);
    setMisses((m) => m + 1);
  };

  return (
    <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-graphite-950">
      <div className="relative aspect-[4/5] sm:aspect-[16/9]">
        <CharacterBackdrop character={character} />

        {/* HUD */}
        <div className="absolute inset-x-0 top-0 z-10 flex items-center justify-between gap-2 p-3 sm:p-4">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-graphite-950/70 px-3 py-1.5 text-xs text-white tabular-nums">
            <Timer size={13} className="text-yume-300" />
            {Math.ceil(timeLeft)} с
          </span>
          <div className="flex items-center gap-1.5">
            <span className="rounded-full border border-white/10 bg-graphite-950/70 px-3 py-1.5 text-xs text-white tabular-nums">
              {hits} попаданий
            </span>
            {combo > 1 && (
              <span className="rounded-full border border-amber-400/30 bg-amber-500/15 px-2.5 py-1.5 text-xs font-semibold text-amber-200 tabular-nums">
                <Zap size={11} className="mr-1 inline" />×{combo}
              </span>
            )}
          </div>
        </div>

        {/* Targets */}
        {phase === 'running' &&
          targets.map((t) => {
            // Спрайты — арт-серия (public/art). Фон чёрный: screen убирает его,
            // оставляя только свечение цели.
            const sprite = ['/art/sprite-heart.webp', '/art/sprite-star.webp', '/art/sprite-note.webp'][t.kind];
            return (
              <button
                key={t.id}
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  hitTarget(t.id);
                }}
                style={{ left: `${t.x}%`, top: `${t.y}%` }}
                className="arcade-target absolute z-10 flex h-12 w-12 -translate-x-1/2 -translate-y-1/2 touch-manipulation items-center justify-center rounded-full border border-white/20 bg-graphite-950/65 shadow-[0_0_22px_rgba(124,77,255,0.45)] backdrop-blur-sm active:scale-90"
                aria-label="Попасть по цели"
              >
                <img
                  src={sprite}
                  alt=""
                  draggable={false}
                  className="h-8 w-8 object-contain"
                  style={{ mixBlendMode: 'screen' }}
                />
              </button>
            );
          })}

        {/* Start / idle */}
        {phase === 'idle' && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-4 p-6 text-center">
            <span className="flex h-16 w-16 items-center justify-center rounded-full border border-yume-400/30 bg-yume-500/15 text-yume-200">
              <Target size={30} />
            </span>
            <div>
              <h3 className="font-display text-2xl font-bold text-white">Аим по персонажу</h3>
              <p className="mt-1 max-w-xs text-sm text-graphite-300">
                30 секунд. Тапай по сердечкам, звёздам и нотам, пока они не растворились.
                Промах — истёкшая цель.
              </p>
            </div>
            <button onClick={start} className="btn-primary text-base">
              <Play size={17} /> Начать
            </button>
          </div>
        )}

        {phase === 'running' && (
          <button
            onClick={() => setPhase('done')}
            className="absolute bottom-3 right-3 z-10 rounded-full border border-white/10 bg-graphite-950/70 px-3 py-1.5 text-[11px] text-graphite-300"
          >
            Закончить
          </button>
        )}

        {phase === 'done' && result && (
          <ResultCard result={result} onRetry={start} onMenu={onMenu} />
        )}

        {/* Декор: линия попадания не нужна, но подсказка снизу помогает */}
        <p className="absolute bottom-3 left-3 z-10 text-[10px] text-graphite-500">
          Цель живёт 1,25 с
        </p>
      </div>
      {phase === 'running' && (
        <button
          // pointerdown, не click: цель исчезает на pointerdown, и её click
          // прилетел бы в подложку, записав попадание как промах.
          onPointerDown={missTarget}
          className="absolute inset-0 z-0 cursor-default"
          aria-label="Промах по полю"
          tabIndex={-1}
        />
      )}
    </div>
  );
}

function RhythmGame({
  character,
  onAward,
  onMenu,
}: {
  character?: GameCharacter;
  onAward: (hits: number) => Promise<void>;
  onMenu: () => void;
}) {
  const [phase, setPhase] = useState<'idle' | 'running' | 'done'>('idle');
  const [muted, setMuted] = useState(false);
  const [timeLeft, setTimeLeft] = useState(RHYTHM_SECONDS);
  const [notes, setNotes] = useState<Note[]>([]);
  const [judge, setJudge] = useState('READY');
  const [judgeKey, setJudgeKey] = useState(0);
  const [combo, setCombo] = useState(0);
  const [best, setBest] = useState(0);
  const [score, setScore] = useState(0);
  const [misses, setMisses] = useState(0);
  const [result, setResult] = useState<RunResult | null>(null);
  const chartRef = useRef<Note[]>([]);
  const startedRef = useRef(0);
  const hitRef = useRef<Set<number>>(new Set());
  const missedRef = useRef<Set<number>>(new Set());
  const scoreRef = useRef(0);
  const awardedRef = useRef(false);
  const judgeTimer = useRef<number | null>(null);

  const flashJudge = useCallback((text: string) => {
    setJudge(text);
    setJudgeKey((k) => k + 1);
    if (judgeTimer.current) window.clearTimeout(judgeTimer.current);
    judgeTimer.current = window.setTimeout(() => setJudge(''), 320);
  }, []);

  useChiptune(phase === 'running' && !muted);

  useEffect(
    () => () => {
      if (judgeTimer.current) window.clearTimeout(judgeTimer.current);
    },
    [],
  );

  useEffect(() => {
    if (phase !== 'running') return;
    let raf = 0;

    const loop = () => {
      const now = performance.now();
      const elapsed = now - startedRef.current;
      const left = Math.max(0, RHYTHM_SECONDS - elapsed / 1000);
      setTimeLeft(left);

      // Пропущенные ноты: после окна попадания уходят в промах.
      for (const note of chartRef.current) {
        if (
          now > note.hitAt + 170 &&
          !hitRef.current.has(note.id) &&
          !missedRef.current.has(note.id)
        ) {
          missedRef.current.add(note.id);
          setMisses((m) => m + 1);
          setCombo(0);
          flashJudge('MISS');
        }
      }

      const visible = chartRef.current.filter(
        (n) =>
          n.hitAt - now <= RHYTHM_TRAVEL_MS &&
          n.hitAt - now >= -170 &&
          !hitRef.current.has(n.id) &&
          !missedRef.current.has(n.id),
      );
      setNotes(visible);

      if (left <= 0) {
        setPhase('done');
        return;
      }
      raf = requestAnimationFrame(loop);
    };

    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [phase, flashJudge]);

  useEffect(() => {
    if (phase !== 'done' || awardedRef.current) return;
    awardedRef.current = true;
    const earned = Math.min(MAX_AWARD, Math.round(scoreRef.current / 4));
    setResult({
      label: 'Ритм',
      value: `${scoreRef.current} очков`,
      hint: `Комбо ${best} · промахов ${misses}`,
      earned,
    });
    void onAward(earned);
  }, [phase, best, misses, onAward]);

  const start = useCallback(() => {
    awardedRef.current = false;
    hitRef.current = new Set();
    missedRef.current = new Set();
    scoreRef.current = 0;
    const started = performance.now();
    startedRef.current = started;
    chartRef.current = Array.from({ length: RHYTHM_NOTE_COUNT }, (_, i) => ({
      id: i,
      // Рисунок чередует дорожки, чтобы не было двух одинаковых подряд.
      lane: (i * 3 + Math.floor(i / 4)) % 4,
      hitAt: started + 2400 + i * RHYTHM_STEP_MS,
    }));
    setNotes([]);
    setTimeLeft(RHYTHM_SECONDS);
    setJudge('READY');
    setCombo(0);
    setBest(0);
    setScore(0);
    setMisses(0);
    setResult(null);
    setPhase('running');
  }, []);

  const tapLane = useCallback(
    (lane: number) => {
      if (phase !== 'running') return;
      const now = performance.now();
      const candidate = chartRef.current
        .filter(
          (n) =>
            n.lane === lane &&
            !hitRef.current.has(n.id) &&
            !missedRef.current.has(n.id) &&
            Math.abs(n.hitAt - now) <= 190,
        )
        .sort((a, b) => Math.abs(a.hitAt - now) - Math.abs(b.hitAt - now))[0];

      if (!candidate) {
        setCombo(0);
        flashJudge('MISS');
        return;
      }

      const delta = Math.abs(candidate.hitAt - now);
      const grade = delta <= 55 ? 'PERFECT' : delta <= 110 ? 'GOOD' : 'OK';
      const points = grade === 'PERFECT' ? 3 : grade === 'GOOD' ? 2 : 1;
      hitRef.current.add(candidate.id);
      scoreRef.current += points;
      setScore(scoreRef.current);
      setNotes((prev) => prev.filter((n) => n.id !== candidate.id));
      setCombo((c) => {
        const next = c + 1;
        setBest((b) => Math.max(b, next));
        return next;
      });
      flashJudge(grade);
    },
    [phase, flashJudge],
  );

  useEffect(() => {
    if (phase !== 'running') return;
    const map: Record<string, number> = { d: 0, f: 1, j: 2, k: 3 };
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const lane = map[e.key.toLowerCase()];
      if (lane === undefined) return;
      e.preventDefault();
      tapLane(lane);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, tapLane]);

  return (
    <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-graphite-950">
      <div className="relative h-[min(72dvh,560px)] min-h-[420px]">
        <CharacterBackdrop character={character} />

        <div className="absolute inset-x-0 top-0 z-20 flex items-center justify-between gap-2 p-3 sm:p-4">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-graphite-950/70 px-3 py-1.5 text-xs text-white tabular-nums">
            <Timer size={13} className="text-yume-300" />
            {Math.ceil(timeLeft)} с
          </span>
          <div className="flex items-center gap-1.5">
            {combo > 1 && (
              <span className="rounded-full border border-amber-400/30 bg-amber-500/15 px-2.5 py-1.5 text-xs font-semibold text-amber-200 tabular-nums">
                <Zap size={11} className="mr-1 inline" />×{combo}
              </span>
            )}
            <span className="rounded-full border border-white/10 bg-graphite-950/70 px-3 py-1.5 text-xs text-white tabular-nums">
              {score} очков
            </span>
            <button
              onClick={() => setMuted((m) => !m)}
              className="rounded-full border border-white/10 bg-graphite-950/70 p-2 text-graphite-300 hover:text-white"
              aria-label={muted ? 'Включить музыку' : 'Выключить музыку'}
            >
              {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
            </button>
          </div>
        </div>

        {/* Сцена: 4 дорожки и падающие ноты */}
        <div className="absolute inset-x-3 bottom-20 top-16 z-10 grid grid-cols-4 gap-1.5 sm:inset-x-6">
          {[0, 1, 2, 3].map((lane) => (
            <div
              key={lane}
              className="relative overflow-hidden rounded-xl border border-white/5 bg-graphite-950/35"
            >
              <div className="absolute inset-x-0 bottom-[14%] h-px bg-yume-300/40" />
              {notes
                .filter((n) => n.lane === lane)
                .map((n) => {
                  const progress = 1 - (n.hitAt - performance.now()) / RHYTHM_TRAVEL_MS;
                  const y = Math.max(0, Math.min(1, progress)) * 78;
                  return (
                    <span
                      key={n.id}
                      style={{ top: `${6 + y}%` }}
                      className="pointer-events-none absolute left-1/2 flex h-9 w-[82%] -translate-x-1/2 items-center justify-center"
                    >
                      {/* Ноты — из той же арт-серии: чёрный фон снимает screen. */}
                      <img
                        src={n.id % 5 === 4 ? '/art/sprite-spark.webp' : '/art/sprite-note.webp'}
                        alt=""
                        draggable={false}
                        className="h-full w-auto object-contain"
                        style={{ mixBlendMode: 'screen' }}
                      />
                    </span>
                  );
                })}
            </div>
          ))}
        </div>

        {judge && phase === 'running' && (
          <p
            key={judgeKey}
            className={`arcade-judge pointer-events-none absolute inset-x-0 top-[38%] z-20 text-center font-display text-3xl font-black tracking-wide sm:text-4xl ${
              judge === 'PERFECT'
                ? 'text-yume-200'
                : judge === 'GOOD'
                  ? 'text-emerald-300'
                  : judge === 'OK'
                    ? 'text-amber-300'
                    : 'text-red-300'
            }`}
          >
            {judge}
          </p>
        )}

        {/* Клавиши-дорожки: большая зона для пальца */}
        <div className="absolute inset-x-3 bottom-3 z-20 grid grid-cols-4 gap-1.5 sm:inset-x-6">
          {LANE_KEYS.map((key, lane) => (
            <button
              key={key}
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                tapLane(lane);
              }}
              disabled={phase !== 'running'}
              className="h-14 touch-manipulation rounded-xl border border-white/10 bg-white/[0.04] font-display text-sm font-bold text-graphite-200 transition-colors active:border-yume-300/60 active:bg-yume-500/20 disabled:opacity-40 sm:h-16"
              aria-label={`Дорожка ${key}`}
            >
              {key}
            </button>
          ))}
        </div>

        {phase === 'idle' && (
          <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-4 bg-graphite-950/50 p-6 text-center backdrop-blur-[2px]">
            <span className="flex h-16 w-16 items-center justify-center rounded-full border border-yume-400/30 bg-yume-500/15 text-yume-200">
              <Music2 size={30} />
            </span>
            <div>
              <h3 className="font-display text-2xl font-bold text-white">Ритм персонажа</h3>
              <p className="mt-1 max-w-xs text-sm text-graphite-300">
                Ноты падают к линии. Жми D / F / J / K или тапай дорожку в момент касания.
                Чиптюн включается вместе с забегом.
              </p>
            </div>
            <button onClick={start} className="btn-primary text-base">
              <Play size={17} /> Начать
            </button>
          </div>
        )}

        {phase === 'running' && (
          <button
            onClick={() => setPhase('done')}
            className="absolute right-3 top-16 z-20 rounded-full border border-white/10 bg-graphite-950/70 px-3 py-1.5 text-[11px] text-graphite-300"
          >
            Закончить
          </button>
        )}

        {phase === 'done' && result && (
          <ResultCard result={result} onRetry={start} onMenu={onMenu} />
        )}
      </div>
    </div>
  );
}

export default function Arcade({ character, multiplier, onAward, onBack }: ArcadeProps) {
  const [mode, setMode] = useState<Mode | null>(null);
  const menu = () => setMode(null);

  if (mode === 'aim') {
    return (
      <div className="space-y-3">
        <button onClick={menu} className="btn-outline text-xs py-2 px-3">
          <ArrowLeft size={14} /> Мини-игры
        </button>
        <AimGame character={character} onAward={onAward} onMenu={menu} />
      </div>
    );
  }

  if (mode === 'rhythm') {
    return (
      <div className="space-y-3">
        <button onClick={menu} className="btn-outline text-xs py-2 px-3">
          <ArrowLeft size={14} /> Мини-игры
        </button>
        <RhythmGame character={character} onAward={onAward} onMenu={menu} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <button
          onClick={() => setMode('aim')}
          className="card card-hover overflow-hidden p-5 text-left"
        >
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-yume-400/25 bg-yume-500/15 text-yume-200">
            <Target size={24} />
          </span>
          <h3 className="mt-3 font-display text-lg font-bold text-white">Аим по персонажу</h3>
          <p className="mt-1 text-sm text-graphite-400">
            30 секунд, цели в случайных точках. Сердечки, звёзды и ноты — как осколки образа.
          </p>
          <span className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-yume-300">
            <Play size={13} /> Играть
          </span>
        </button>

        <button
          onClick={() => setMode('rhythm')}
          className="card card-hover overflow-hidden p-5 text-left"
        >
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-blossom-500/25 bg-blossom-500/15 text-blossom-400">
            <Music2 size={24} />
          </span>
          <h3 className="mt-3 font-display text-lg font-bold text-white">Ритм персонажа</h3>
          <p className="mt-1 text-sm text-graphite-400">
            Четыре дорожки, падающие ноты и чиптюн-луп. Попадай в момент касания линии.
          </p>
          <span className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-blossom-400">
            <Play size={13} /> Играть
          </span>
        </button>
      </div>

      <div className="card flex items-center gap-3 p-4">
        {character?.avatar_url ? (
          <span className="h-11 w-11 shrink-0 overflow-hidden rounded-xl border border-white/10">
            <SmartImage
              src={mediaUrl(character.avatar_url)}
              alt={character.name}
              fallbackLabel={character.name}
              className="h-full w-full object-cover"
            />
          </span>
        ) : (
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/10 text-graphite-400">
            <Gamepad2 size={18} />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-white">
            {character ? character.name : 'Выбери персонажа'}
          </p>
          <p className="text-[11px] text-graphite-500">
            Очки за забег начисляет game-api: до {MAX_AWARD} за попытку, бустер ×{multiplier} учтён.
          </p>
        </div>
      </div>

      {onBack && (
        <button onClick={onBack} className="btn-outline text-xs py-2 px-3">
          <ArrowLeft size={14} /> Назад к игре
        </button>
      )}
    </div>
  );
}
