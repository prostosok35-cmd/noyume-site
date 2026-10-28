import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { wallpapers, resolveWallpaperId } from '@/data/content';
import { initClickSounds, isSfxTheme } from '@/services/sfx';

interface AppearanceSettings {
  wallpaperId: string;
  opacity: number;
  blur: number;
  effects: boolean;
  /** SFX-тема кликов: отдельный слой оформления (не тема и не фон). */
  sfx: string;
}

interface AppearanceContextValue {
  settings: AppearanceSettings;
  setWallpaper: (id: string) => void;
  setOpacity: (v: number) => void;
  setBlur: (v: number) => void;
  toggleEffects: () => void;
  setSfx: (theme: string) => void;
  currentWallpaper: (typeof wallpapers)[number];
}

const defaultSettings: AppearanceSettings = {
  wallpaperId: 'default',
  opacity: 60,
  blur: 0,
  effects: true,
  sfx: 'off', // по умолчанию тихо — звук только по выбору пользователя
};

const AppearanceContext = createContext<AppearanceContextValue | null>(null);

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<AppearanceSettings>(() => {
    try {
      const saved = localStorage.getItem('noyume-appearance');
      if (saved) {
        const merged = { ...defaultSettings, ...(JSON.parse(saved) as AppearanceSettings) };
        // Битая сохранённая тема звука не мешает сайту — молча сбрасываем на off.
        if (!isSfxTheme(merged.sfx)) merged.sfx = 'off';
        return merged;
      }
    } catch {
      /* ignore */
    }
    return defaultSettings;
  });

  useEffect(() => {
    localStorage.setItem('noyume-appearance', JSON.stringify(settings));
  }, [settings]);

  /** Один глобальный слушатель на всё приложение; тема всегда свежая. */
  const sfxRef = useRef(settings.sfx);
  sfxRef.current = settings.sfx;
  useEffect(() => initClickSounds(() => sfxRef.current), []);

  // Старые id сезонов (season-autumn) живут в сохранённых настройках —
  // приводим их к годовой схеме, чтобы фон не слетал на дефолт.
  const currentWallpaper =
    wallpapers.find((w) => w.id === resolveWallpaperId(settings.wallpaperId)) ?? wallpapers[0];

  const value: AppearanceContextValue = {
    settings,
    setWallpaper: (wallpaperId) => setSettings((s) => ({ ...s, wallpaperId })),
    setOpacity: (opacity) => setSettings((s) => ({ ...s, opacity })),
    setBlur: (blur) => setSettings((s) => ({ ...s, blur })),
    toggleEffects: () => setSettings((s) => ({ ...s, effects: !s.effects })),
    setSfx: (sfx) => setSettings((s) => ({ ...s, sfx })),
    currentWallpaper,
  };

  return (
    <AppearanceContext.Provider value={value}>
      {children}
    </AppearanceContext.Provider>
  );
}

export function useAppearance() {
  const ctx = useContext(AppearanceContext);
  if (!ctx)
    throw new Error('useAppearance must be used within AppearanceProvider');
  return ctx;
}
