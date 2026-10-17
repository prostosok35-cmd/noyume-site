import { useAppearance } from '@/context/AppearanceContext';
import Starfield from './Starfield';

export default function Background() {
  const { settings, currentWallpaper } = useAppearance();
  const hasImage = Boolean(currentWallpaper.image);

  return (
    <div className="fixed inset-0 z-0 overflow-hidden">
      {/* Base gradient */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse at 20% 0%, #1a1535 0%, transparent 50%), radial-gradient(ellipse at 80% 100%, #1e1838 0%, transparent 50%), linear-gradient(180deg, #131318 0%, #0d0d11 100%)',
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
