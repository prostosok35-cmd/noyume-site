/**
 * SFX-темы кликов (идея пользователя: «звуки нажатий в дополнение к темам
 * и фонам»): короткие звуки поверх интерфейса. Синтезируются WebAudio
 * на лету — аудиофайлов и сетевых запросов нет.
 * Тема «off» — тишина (значение по умолчанию, звук рождается только по выбору).
 */

export type SfxTheme = 'off' | 'soft' | 'mech' | 'arcade';

export const SFX_THEMES: readonly SfxTheme[] = ['off', 'soft', 'mech', 'arcade'];

export function isSfxTheme(value: string): value is SfxTheme {
  return (SFX_THEMES as readonly string[]).includes(value);
}

interface Profile {
  freq: number;
  decay: number; // сек
  type: OscillatorType;
  gain: number;
  sweep?: number; // на сколько Гц уезжает частота за клик
}

const PROFILES: Record<SfxTheme, Profile | null> = {
  off: null,
  soft: { freq: 660, decay: 0.06, type: 'sine', gain: 0.035 },
  mech: { freq: 220, decay: 0.05, type: 'square', gain: 0.025, sweep: -60 },
  arcade: { freq: 880, decay: 0.09, type: 'triangle', gain: 0.04, sweep: 240 },
};

let audioCtx: AudioContext | null = null;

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

/** Короткий клик выбранной темы; безопасен при отсутствии AudioContext. */
export function playClick(theme: string): void {
  const profile = PROFILES[theme as SfxTheme] ?? null;
  if (!profile) return; // 'off' и незнакомые значения молчат
  const audio = ensureAudio();
  if (!audio) return;
  const now = audio.currentTime;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = profile.type;
  osc.frequency.setValueAtTime(profile.freq, now);
  if (profile.sweep) {
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(60, profile.freq + profile.sweep),
      now + profile.decay,
    );
  }
  gain.gain.setValueAtTime(profile.gain, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + profile.decay);
  osc.connect(gain).connect(audio.destination);
  osc.start(now);
  osc.stop(now + profile.decay + 0.02);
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
    if (el) playClick(getTheme());
  };
  document.addEventListener('pointerdown', handler, true);
  return () => document.removeEventListener('pointerdown', handler, true);
}
