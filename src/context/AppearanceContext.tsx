import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { wallpapers } from '@/data/content';

interface AppearanceSettings {
  wallpaperId: string;
  opacity: number;
  blur: number;
  effects: boolean;
}

interface AppearanceContextValue {
  settings: AppearanceSettings;
  setWallpaper: (id: string) => void;
  setOpacity: (v: number) => void;
  setBlur: (v: number) => void;
  toggleEffects: () => void;
  currentWallpaper: (typeof wallpapers)[number];
}

const defaultSettings: AppearanceSettings = {
  wallpaperId: 'default',
  opacity: 60,
  blur: 0,
  effects: true,
};

const AppearanceContext = createContext<AppearanceContextValue | null>(null);

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<AppearanceSettings>(() => {
    try {
      const saved = localStorage.getItem('noyume-appearance');
      if (saved) return { ...defaultSettings, ...JSON.parse(saved) };
    } catch {
      /* ignore */
    }
    return defaultSettings;
  });

  useEffect(() => {
    localStorage.setItem('noyume-appearance', JSON.stringify(settings));
  }, [settings]);

  const currentWallpaper =
    wallpapers.find((w) => w.id === settings.wallpaperId) ?? wallpapers[0];

  const value: AppearanceContextValue = {
    settings,
    setWallpaper: (wallpaperId) => setSettings((s) => ({ ...s, wallpaperId })),
    setOpacity: (opacity) => setSettings((s) => ({ ...s, opacity })),
    setBlur: (blur) => setSettings((s) => ({ ...s, blur })),
    toggleEffects: () => setSettings((s) => ({ ...s, effects: !s.effects })),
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
