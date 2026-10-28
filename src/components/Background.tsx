import { isCssBackground } from '@/data/content';
import { useAppearance } from '@/context/AppearanceContext';
import Starfield from './Starfield';

const BASE_GRADIENT =
  'radial-gradient(ellipse at 20% 0%, #1a1535 0%, transparent 50%), radial-gradient(ellipse at 80% 100%, #1e1838 0%, transparent 50%), linear-gradient(180deg, #131318 0%, #0d0d11 100%)';

export default function Background() {
  const { settings, currentWallpaper } = useAppearance();
  const isCss = Boolean(currentWallpaper.image) && isCssBackground(currentWallpaper.image);
  const hasImage = Boolean(currentWallpaper.image) && !isCss;

  return (
    <div className="fixed inset-0 z-0 overflow-hidden">
      {/* Base gradient — для без-фона; для системного сезонного фона
          здесь рендерится его CSS-градиент (opacity/blur применять нельзя —
          они «съели» бы тёмную подложку, поэтому применяем к слою поверх). */}
      <div
        className="absolute inset-0 transition-all duration-700"
        style={{
          background: isCss ? currentWallpaper.image : BASE_GRADIENT,
          opacity: isCss ? settings.opacity / 100 : 1,
          filter: isCss && settings.blur ? `blur(${settings.blur}px)` : 'none',
          transform: isCss && settings.blur ? 'scale(1.05)' : 'none',
        }}
      />

      {/* Wallpaper image */}
      {hasImage && (
        <div
          className="absolute inset-0 transition-all duration-700"
          style={{
            backgroundImage: `url(${currentWallpaper.image})`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
            opacity: settings.opacity / 100,
            filter: settings.blur ? `blur(${settings.blur}px)` : 'none',
            transform: settings.blur ? 'scale(1.05)' : 'none',
          }}
        />
      )}

      {/* Dark overlay for readability */}
      {hasImage && (
        <div
          className="absolute inset-0 transition-opacity duration-700"
          style={{
            background:
              'linear-gradient(180deg, rgba(13,13,17,0.4) 0%, rgba(13,13,17,0.7) 100%)',
          }}
        />
      )}

      {/* Nebula glow accents */}
      {settings.effects && (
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

      {/* Stars */}
      {settings.effects && <Starfield />}
    </div>
  );
}
