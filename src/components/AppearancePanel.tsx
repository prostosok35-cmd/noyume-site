import { useState } from 'react';
import { X, Check, Sparkles, Lock, Volume2, Leaf } from 'lucide-react';
import { useAppearance } from '@/context/AppearanceContext';
import { useLang } from '@/context/LanguageContext';
import {
  wallpapers,
  themes,
  isCssBackground,
  seasonalWallpaperId,
  seasonalSets,
  seasonalSetFor,
  resolveWallpaperId,
  SEASONS,
} from '@/data/content';
import { SFX_THEMES, playClick } from '@/services/sfx';
import { THEME_SWATCH } from './YumePanel';

interface AppearancePanelProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Вкладки «Обои / Сезоны». Сезоны — годовые наборы: выпадающий список по
 * годам («2026 — 2027», «2027 — 2028»…) и четыре фона выбранного года.
 * Новый год добавляется одной записью в seasonalSets.
 */
function BackgroundSection({
  wallpaperId,
  setWallpaper,
}: {
  wallpaperId: string;
  setWallpaper: (id: string) => void;
}) {
  const selectedId = resolveWallpaperId(wallpaperId);
  const selectedWallpaper = wallpapers.find((w) => w.id === selectedId);
  const [tab, setTab] = useState<'main' | 'seasons'>(
    selectedWallpaper?.season ? 'seasons' : 'main',
  );
  const nowSetId = seasonalSetFor().id;
  const [yearId, setYearId] = useState(selectedWallpaper?.seasonYear ?? nowSetId);
  const yearSet = seasonalSets.find((s) => s.id === yearId) ?? seasonalSets[0];
  const list =
    tab === 'seasons'
      ? SEASONS.map((season) =>
          wallpapers.find((w) => w.seasonYear === yearSet.id && w.season === season),
        ).filter((w): w is (typeof wallpapers)[number] => Boolean(w))
      : wallpapers.filter((w) => !w.season);
  const seasonNow = seasonalWallpaperId();

  const tabs: { id: 'main' | 'seasons'; label: string }[] = [
    { id: 'main', label: 'Обои' },
    { id: 'seasons', label: 'Сезоны 🌸❄️🍂☀️' },
  ];

  return (
    <section>
      <div className="flex items-center gap-1 mb-3">
        {tabs.map((tb) => (
          <button
            key={tb.id}
            onClick={() => setTab(tb.id)}
            className={`px-3 py-2 rounded-xl text-xs sm:text-sm font-medium border transition-all min-w-0 truncate ${
              tab === tb.id
                ? 'border-yume-400 bg-yume-500/10 text-white'
                : 'border-white/10 text-graphite-300 hover:text-white hover:border-white/25'
            }`}
          >
            {tb.label}
          </button>
        ))}
      </div>
      {tab === 'seasons' && (
        <label className="flex items-center gap-2 mb-3">
          <span className="text-xs text-graphite-400 shrink-0">Годовой набор</span>
          <select
            value={yearSet.id}
            onChange={(e) => setYearId(e.target.value)}
            className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-graphite-900 border border-white/10 text-sm text-white focus:outline-none focus:border-yume-400/60 transition-colors"
          >
            {seasonalSets.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
                {s.id === nowSetId ? ' · сейчас' : ''}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
        {list.map((wp) => {
          const css = Boolean(wp.image) && isCssBackground(wp.image);
          const isSelected = selectedId === wp.id;
          const isSeasonNow = wp.id === seasonNow;
          return (
            <button
              key={wp.id}
              onClick={() => setWallpaper(wp.id)}
              className={`relative aspect-video rounded-xl overflow-hidden border-2 transition-all duration-200 ${
                isSelected
                  ? 'border-yume-400 ring-2 ring-yume-400/30'
                  : 'border-white/10 hover:border-white/25'
              }`}
            >
              {css ? (
                <div className="w-full h-full" style={{ background: wp.image }} />
              ) : wp.image ? (
                <img src={wp.image} alt={wp.name} loading="lazy" className="w-full h-full object-cover" />
              ) : (
                <div
                  className="w-full h-full"
                  style={{
                    background:
                      'radial-gradient(ellipse at 30% 20%, #1a1535 0%, transparent 60%), linear-gradient(180deg, #1a1a20 0%, #0d0d11 100%)',
                  }}
                />
              )}
              {isSeasonNow && !isSelected && (
                <span className="absolute top-1.5 right-1.5 badge bg-white/15 text-white/90 backdrop-blur-sm px-1.5 py-0.5 text-[10px]">
                  <Leaf size={9} />
                  сезон
                </span>
              )}
              {isSelected && (
                <div className="absolute inset-0 bg-yume-500/20 flex items-center justify-center">
                  <div className="bg-yume-500 rounded-full p-1">
                    <Check size={14} className="text-white" />
                  </div>
                </div>
              )}
              <span className="absolute bottom-0 left-0 right-0 px-2 py-1 text-xs text-white bg-graphite-950/70 truncate">
                {wp.name}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

export default function AppearancePanel({ open, onClose }: AppearancePanelProps) {
  const { settings, setWallpaper, setTheme, setOpacity, setBlur, toggleEffects, setSfx } =
    useAppearance();
  const { t } = useLang();
  const sfxLabel: Record<string, string> = {
    off: t.appearance.sfxOff,
    soft: t.appearance.sfxSoft,
    mech: t.appearance.sfxMech,
    arcade: t.appearance.sfxArcade,
  };

  if (!open) return null;

  return (
    <>
      <div
        className="fixed inset-0 z-50 bg-graphite-950/60 backdrop-blur-sm animate-fade-in"
        onClick={onClose}
      />
      <div
        className="fixed top-0 right-0 bottom-0 z-50 w-full max-w-sm bg-graphite-900/95 backdrop-blur-xl border-l border-white/10 overflow-y-auto overflow-x-hidden animate-fade-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 bg-graphite-900/95 backdrop-blur-xl border-b border-white/5 px-5 py-4 flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold text-white flex items-center gap-2">
            <Sparkles size={18} className="text-yume-400" />
            {t.appearance.title}
          </h2>
          <button
            onClick={onClose}
            className="p-2 rounded-lg border border-white/10 text-graphite-300 hover:text-white hover:border-white/20 transition-all"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-6">
          {/* Background — два таба: обычные / сезонная мини-галерея */}
          <BackgroundSection
            wallpaperId={settings.wallpaperId}
            setWallpaper={setWallpaper}
          />
          {/* Sliders */}
          <section className="space-y-4">
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-sm font-semibold text-graphite-200">
                  {t.appearance.opacity}
                </label>
                <span className="text-xs text-graphite-400 tabular-nums">
                  {settings.opacity}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={settings.opacity}
                onChange={(e) => setOpacity(Number(e.target.value))}
                className="w-full accent-yume-500 cursor-pointer"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-sm font-semibold text-graphite-200">
                  {t.appearance.blur}
                </label>
                <span className="text-xs text-graphite-400 tabular-nums">
                  {settings.blur}px
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={20}
                value={settings.blur}
                onChange={(e) => setBlur(Number(e.target.value))}
                className="w-full accent-yume-500 cursor-pointer"
              />
            </div>

            <div>
              <label className="flex items-center justify-between cursor-pointer">
                <span className="text-sm font-semibold text-graphite-200">
                  {t.appearance.effects}
                </span>
                <button
                  onClick={toggleEffects}
                  className={`relative w-11 h-6 rounded-full transition-colors duration-200 ${
                    settings.effects ? 'bg-yume-500' : 'bg-graphite-600'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform duration-200 ${
                      settings.effects ? 'translate-x-5' : ''
                    }`}
                  />
                </button>
              </label>
            </div>
          </section>

          {/* SFX — отдельный слой оформления поверх тем/фонов */}
          <section>
            <h3 className="text-sm font-semibold text-graphite-200 mb-1 flex items-center gap-2">
              <Volume2 size={15} className="text-yume-400" />
              {t.appearance.sfxTitle}
            </h3>
            <p className="text-xs text-graphite-500 mb-3">{t.appearance.sfxHint}</p>
            <div className="grid grid-cols-2 gap-2">
              {SFX_THEMES.map((sfx) => (
                <button
                  key={sfx}
                  // Звук играет только этот обработчик: глобальный клик молчит,
                  // иначе старый и новый клик звучали бы одновременно.
                  data-sfx-silent
                  onClick={() => {
                    setSfx(sfx);
                    playClick(sfx);
                  }}
                  className={`min-w-0 px-3 sm:px-4 py-2.5 rounded-xl text-xs sm:text-sm font-medium border truncate transition-all ${
                    settings.sfx === sfx
                      ? 'border-yume-400 bg-yume-500/10 text-white'
                      : 'border-white/10 text-graphite-300 hover:text-white hover:border-white/25'
                  }`}
                >
                  {sfxLabel[sfx] ?? sfx}
                </button>
              ))}
            </div>
          </section>

          {/* Themes: modern / Windows XP / Y2K. Темы меняют палитру и шрифт,
              фон остаётся отдельным слоем и не сбрасывается. */}
          <section>
            <h3 className="text-sm font-semibold text-graphite-200 mb-1">
              {t.appearance.themes}
            </h3>
            <p className="text-xs text-graphite-500 mb-3">{t.appearance.themeHint}</p>
            <div className="space-y-2">
              {themes.map((theme) => {
                const selected = settings.theme === theme.id;
                const locked = theme.status !== 'active';
                return (
                  <button
                    key={theme.id}
                    type="button"
                    disabled={locked}
                    aria-pressed={selected}
                    onClick={() => setTheme(theme.id)}
                    className={`w-full flex items-center justify-between px-3 sm:px-4 py-3 rounded-xl border text-left transition-all ${
                      selected
                        ? 'border-yume-400/60 bg-yume-500/15'
                        : locked
                          ? 'border-white/5 bg-graphite-800/40 cursor-not-allowed'
                          : 'border-white/10 bg-graphite-800/40 hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        aria-hidden
                        className="w-8 h-6 rounded-md shrink-0 border border-white/10"
                        style={{ background: THEME_SWATCH[theme.id] ?? THEME_SWATCH.modern }}
                      />
                      <span className="min-w-0">
                        <span
                          className={`block text-sm font-medium truncate ${
                            locked ? 'text-graphite-400' : 'text-white'
                          }`}
                        >
                          {theme.name}
                        </span>
                        {!locked && (
                          <span className="block text-[10px] text-graphite-500">
                            {theme.id === 'modern'
                              ? 'Inter + Sora, ночная палитра'
                              : theme.id === 'windows-xp'
                                ? 'Bliss, Luna-заголовок, Tahoma, панель задач'
                                : 'Жидкий хром, глянец, пузыри, Michroma'}
                          </span>
                        )}
                      </span>
                    </div>
                    {locked ? (
                      <span className="badge bg-graphite-700 text-graphite-400 flex items-center gap-1 shrink-0">
                        <Lock size={10} />
                        {t.appearance.comingSoon}
                      </span>
                    ) : selected ? (
                      <span className="badge bg-yume-500/20 text-yume-300 flex items-center gap-1 shrink-0">
                        <Check size={11} />
                        {t.appearance.active}
                      </span>
                    ) : (
                      <span className="text-[11px] text-graphite-400 shrink-0">Выбрать</span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
