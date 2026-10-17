import { X, Check, Sparkles, Lock } from 'lucide-react';
import { useAppearance } from '@/context/AppearanceContext';
import { useLang } from '@/context/LanguageContext';
import { wallpapers, themes } from '@/data/content';

interface AppearancePanelProps {
  open: boolean;
  onClose: () => void;
}

export default function AppearancePanel({ open, onClose }: AppearancePanelProps) {
  const { settings, setWallpaper, setOpacity, setBlur, toggleEffects } =
    useAppearance();
  const { t } = useLang();

  if (!open) return null;

  return (
    <>
      <div
        className="fixed inset-0 z-50 bg-graphite-950/60 backdrop-blur-sm animate-fade-in"
        onClick={onClose}
      />
      <div
        className="fixed top-0 right-0 bottom-0 z-50 w-full max-w-sm bg-graphite-900/95 backdrop-blur-xl border-l border-white/10 overflow-y-auto animate-fade-in"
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

        <div className="p-5 space-y-6">
          {/* Background */}
          <section>
            <h3 className="text-sm font-semibold text-graphite-200 mb-3">
              {t.appearance.background}
            </h3>
            <div className="grid grid-cols-2 gap-3">
              {wallpapers.map((wp) => (
                <button
                  key={wp.id}
                  onClick={() => setWallpaper(wp.id)}
                  className={`relative aspect-video rounded-xl overflow-hidden border-2 transition-all duration-200 ${
                    settings.wallpaperId === wp.id
                      ? 'border-yume-400 ring-2 ring-yume-400/30'
                      : 'border-white/10 hover:border-white/25'
                  }`}
                >
                  {wp.image ? (
                    <img
                      src={wp.image}
                      alt={wp.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div
                      className="w-full h-full"
                      style={{
                        background:
                          'radial-gradient(ellipse at 30% 20%, #1a1535 0%, transparent 60%), linear-gradient(180deg, #1a1a20 0%, #0d0d11 100%)',
                      }}
                    />
                  )}
                  {settings.wallpaperId === wp.id && (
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
              ))}
            </div>
          </section>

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

          {/* Themes */}
          <section>
            <h3 className="text-sm font-semibold text-graphite-200 mb-3">
              {t.appearance.themes}
            </h3>
            <div className="space-y-2">
              {themes.map((theme) => (
                <div
                  key={theme.id}
                  className={`flex items-center justify-between px-4 py-3 rounded-xl border transition-all ${
                    theme.status === 'active'
                      ? 'border-yume-400/40 bg-yume-500/10'
                      : 'border-white/5 bg-graphite-800/40'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span
                      className={`text-sm font-medium ${
                        theme.status === 'active'
                          ? 'text-white'
                          : 'text-graphite-400'
                      }`}
                    >
                      {theme.name}
                    </span>
                  </div>
                  {theme.status === 'active' ? (
                    <span className="badge bg-yume-500/20 text-yume-300">
                      {t.appearance.active}
                    </span>
                  ) : (
                    <span className="badge bg-graphite-700 text-graphite-400 flex items-center gap-1">
                      <Lock size={10} />
                      {t.appearance.comingSoon}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
