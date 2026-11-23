import { isCssBackground } from '@/data/content';
import { useAppearance } from '@/context/AppearanceContext';
import Starfield from './Starfield';

/** Подложка темы — включается, когда обои не выбраны или не загрузились. */
const BASE_GRADIENTS: Record<string, string> = {
  // Modern — арт-серия: ночная долина под млечным путём (public/art).
  modern: "url('/art/wall-night.webp') center / cover no-repeat, #0a0c18",
  // Темы — это сцены, а не градиенты: XP получает Bliss-пейзаж,
  // Y2K — жидкий хром с пузырями (SVG лежат в public/wallpapers).
  'windows-xp':
    "url('/wallpapers/theme-xp-bliss.svg') center / cover no-repeat, linear-gradient(180deg, #123a75 0%, #081b3e 100%)",
  y2k: "url('/wallpapers/theme-y2k-chrome.svg') center / cover no-repeat, linear-gradient(180deg, #0b1b28 0%, #050b12 100%)",
};

/** Затемнение поверх сцен тем: Bliss и хром светлые, без него текст не читается. */
const THEME_SCRIM: Record<string, string> = {
  'windows-xp':
    'linear-gradient(180deg, rgba(4,18,44,0.5) 0%, rgba(4,18,44,0.18) 34%, rgba(4,18,44,0.58) 100%)',
  y2k: 'linear-gradient(180deg, rgba(3,6,16,0.3) 0%, rgba(3,6,16,0.1) 40%, rgba(3,6,16,0.5) 100%)',
};

export default function Background() {
  const { settings, currentWallpaper } = useAppearance();
  const isCss = Boolean(currentWallpaper.image) && isCssBackground(currentWallpaper.image);
  const hasImage = Boolean(currentWallpaper.image) && !isCss;
  // Сцена темы уже нарисована под её читаемость: второй тёмный слой поверх
  // гасил Bliss до ровного синего пятна.
  const isThemeScene = currentWallpaper.id.startsWith('theme-');
  const baseGradient = BASE_GRADIENTS[settings.theme] ?? BASE_GRADIENTS.modern;

  return (
    /* Высота — самая большая версия экрана (lvh), а не текущая: пока на
       телефоне прячется адресная строка, inset-0 меняет высоту слоя,
       background-size: cover пересчитывает масштаб, и фон «зумится»,
       дёргается, а внизу успевает мелькнуть чёрная полоса. */
    <div className="pointer-events-none fixed inset-x-0 top-0 z-0 h-[100lvh] min-h-screen overflow-hidden bg-graphite-950">
      {/* Base gradient — для без-фона; для системного сезонного фона
          здесь рендерится его CSS-градиент (opacity/blur применять нельзя —
          они «съели» бы тёмную подложку, поэтому применяем к слою поверх). */}
      <div
        className="absolute inset-0 transition-opacity duration-700"
        style={{
          background: isCss ? currentWallpaper.image : baseGradient,
          opacity: isCss ? settings.opacity / 100 : 1,
          filter: isCss && settings.blur ? `blur(${settings.blur}px)` : 'none',
          transform: isCss && settings.blur ? 'scale(1.05)' : 'none',
        }}
      />

      {/* Wallpaper image */}
      {hasImage && (
        <div
          className="absolute inset-0 transition-opacity duration-700"
          style={{
            backgroundImage: `url(${currentWallpaper.image})`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
            opacity: isThemeScene ? 1 : settings.opacity / 100,
            filter: settings.blur ? `blur(${settings.blur}px)` : 'none',
            transform: settings.blur ? 'scale(1.05)' : 'none',
          }}
        />
      )}

      {/* Сцена темы всегда под затемнением — иначе светлый пейзаж «съедает» текст. */}
      {THEME_SCRIM[settings.theme] && (
        <div
          className="absolute inset-0"
          style={{ background: THEME_SCRIM[settings.theme] }}
        />
      )}

      {/* Dark overlay for readability (сцены тем уже с затемнением) */}
      {hasImage && !isThemeScene && (
        <div
          className="absolute inset-0 transition-opacity duration-700"
          style={{
            background:
              'linear-gradient(180deg, rgba(13,13,17,0.4) 0%, rgba(13,13,17,0.7) 100%)',
          }}
        />
      )}

      {/* Nebula glow accents (на сценах тем не нужны: там своё небо) */}
      {settings.effects && !isThemeScene && (
        <>
          <div
            className="absolute top-[10%] left-[15%] w-[400px] h-[400px] rounded-full animate-drift-slow"
            style={{
              background:
                'radial-gradient(circle, rgba(124,77,255,0.08) 0%, transparent 70%)',
            }}
          />
          <div
            className="absolute bottom-[20%] right-[10%] w-[350px] h-[350px] rounded-full animate-drift-slow"
            style={{
              background:
                'radial-gradient(circle, rgba(216,90,160,0.06) 0%, transparent 70%)',
              animationDelay: '5s',
            }}
          />
        </>
      )}

      {/* Stars (звёзды только на ночных фонах, не на Bliss и хроме) */}
      {settings.effects && !isThemeScene && <Starfield />}
    </div>
  );
}
