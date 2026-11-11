/**
 * SFX-темы кликов (идея пользователя: «звуки нажатий в дополнение к темам
 * и фонам»): короткие звуки поверх интерфейса. Синтезируются WebAudio
 * на лету — аудиофайлов и сетевых запросов нет.
 *
 * Звук собран как настоящее нажатие механики, а не как пищащий осциллятор:
 *  - tick — шумовой щелчок стема/корпуса (белый шум через полосовой фильтр);
 *  - body — низкий «ток» деки (короткая синусоида, быстро падает по высоте);
 *  - tone — общий срез верха, чтобы клик был глухим и «дорогим», без звона.
 * Каждое нажатие чуть-чуть другое по высоте и громкости (jitter), как у
 * живого свитча: одинаковые сэмплы ухом читаются как синтетика.
 *
 * Тема «off» — тишина (значение по умолчанию, звук рождается только по выбору).
 */

export type SfxTheme = 'off' | 'soft' | 'mech' | 'arcade';

export const SFX_THEMES: readonly SfxTheme[] = ['off', 'soft', 'mech', 'arcade'];

export function isSfxTheme(value: string): value is SfxTheme {
  return (SFX_THEMES as readonly string[]).includes(value);
}

interface Profile {
  /** Частота «деки», Гц: чем ниже, тем глуше и дороже звук. */
  body: number;
  bodyDecay: number; // сек
  bodyGain: number;
  /** Куда уезжает тон деки к концу клика (доля от body): ток, а не писк. */
  bodyDrop: number;
  /** Центр полосы шумового щелчка, Гц. */
  tick: number;
  tickQ: number;
  tickGain: number;
  tickDecay: number;
  /** Срез верха, Гц: ниже — глуше. */
  tone: number;
}

const PROFILES: Record<SfxTheme, Profile | null> = {
  off: null,
  // Тихий смазанный линейный свитч: почти без щелчка, только глухой «тук».
  soft: {
    body: 118,
    bodyDecay: 0.055,
    bodyGain: 0.06,
    bodyDrop: 0.82,
    tick: 760,
    tickQ: 0.9,
    tickGain: 0.035,
    tickDecay: 0.014,
    tone: 3200,
  },
  // Тактильный свитч: отчётливый щелчок + деревянный «ток» деки.
  mech: {
    body: 152,
    bodyDecay: 0.05,
    bodyGain: 0.075,
    bodyDrop: 0.78,
    tick: 1550,
    tickQ: 1.3,
    tickGain: 0.065,
    tickDecay: 0.016,
    tone: 5200,
  },
  // Щелчковый свитч: яркий металлический клик, но без визга.
  arcade: {
    body: 190,
    bodyDecay: 0.042,
    bodyGain: 0.06,
    bodyDrop: 0.72,
    tick: 2850,
    tickQ: 2.2,
    tickGain: 0.085,
    tickDecay: 0.022,
    tone: 7200,
  },
};

let audioCtx: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;

function ensureAudio(): AudioContext | null {
  try {
    if (!audioCtx) {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      audioCtx = new AudioContext();
    }
    if (audioCtx.state === 'suspended') void audioCtx.resume();
    return audioCtx;
  } catch {
    return null; // без звука сайт не ломается
  }
}

/** Белый шум 0.25 с: из него полосовым фильтром вырезается щелчок. */
function getNoise(audio: AudioContext): AudioBuffer {
  if (noiseBuffer) return noiseBuffer;
  const length = Math.floor(audio.sampleRate * 0.25);
  const buffer = audio.createBuffer(1, length, audio.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
  noiseBuffer = buffer;
  return noiseBuffer;
}

/** Короткий клик выбранной темы; безопасен при отсутствии AudioContext. */
export function playClick(theme: string): void {
  const profile = PROFILES[theme as SfxTheme] ?? null;
  if (!profile) return; // 'off' и незнакомые значения молчат
  const audio = ensureAudio();
  if (!audio) return;

  const now = audio.currentTime;
  // ±6% по высоте и ±25% по щелчку: два клика подряд не звучат копией.
  const pitch = 0.94 + Math.random() * 0.12;
  const tickPeak = profile.tickGain * (0.85 + Math.random() * 0.3);

  // Общий срез верха: убирает звон синтеза, оставляет глухой корпус.
  const tone = audio.createBiquadFilter();
  tone.type = 'lowpass';
  tone.frequency.setValueAtTime(profile.tone, now);
  tone.Q.setValueAtTime(0.4, now);
  tone.connect(audio.destination);

  // ── tick: шумовой щелчок ────────────────────────────────────────────
  const noise = audio.createBufferSource();
  noise.buffer = getNoise(audio);
  noise.loop = true;

  const band = audio.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.setValueAtTime(profile.tick * pitch, now);
  band.Q.setValueAtTime(profile.tickQ, now);

  const tickGain = audio.createGain();
  tickGain.gain.setValueAtTime(0.0001, now);
  tickGain.gain.exponentialRampToValueAtTime(tickPeak, now + 0.0012);
  tickGain.gain.exponentialRampToValueAtTime(0.0001, now + profile.tickDecay);

  noise.connect(band).connect(tickGain).connect(tone);
  noise.start(now, Math.random() * 0.15);
  noise.stop(now + profile.tickDecay + 0.02);

  // ── body: низкий «ток» деки ────────────────────────────────────────
  const body = audio.createOscillator();
  body.type = 'sine';
  const bodyFreq = profile.body * pitch;
  body.frequency.setValueAtTime(bodyFreq, now);
  body.frequency.exponentialRampToValueAtTime(
    Math.max(55, bodyFreq * profile.bodyDrop),
    now + profile.bodyDecay,
  );

  const bodyGain = audio.createGain();
  bodyGain.gain.setValueAtTime(0.0001, now);
  bodyGain.gain.exponentialRampToValueAtTime(profile.bodyGain, now + 0.002);
  bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + profile.bodyDecay);

  body.connect(bodyGain).connect(tone);
  body.start(now);
  body.stop(now + profile.bodyDecay + 0.02);
}

/**
 * Глобальные клики: нажатие на кнопку/ссылку/ползунок/селект щёлкает
 * темой пользователя. Слушатель один на документ — без перегрузки.
 */
export function initClickSounds(getTheme: () => string): () => void {
  const handler = (e: PointerEvent) => {
    const el = (e.target as HTMLElement | null)?.closest?.(
      'button, a, input[type="range"], select',
    );
    // data-sfx-silent: элемент сам играет свой звук (выбор SFX-темы), иначе
    // старый клик накладывался бы на новый — слышно как двойной щелчок.
    if (el && !el.closest('[data-sfx-silent]')) playClick(getTheme());
  };
  document.addEventListener('pointerdown', handler, true);
  return () => document.removeEventListener('pointerdown', handler, true);
}
