import SmartImage from '@/components/SmartImage';
import { mediaUrl } from '@/utils/media';

/**
 * Обложка персонажа: сам кадр показывается целиком (`object-contain`), а
 * свободные поля закрывает размытая копия того же изображения. Поэтому
 * портрет в полный рост не обрезается ни в ленте, ни в профиле.
 */
export function CharacterCover({
  src,
  alt,
  fallbackLabel,
  className = '',
}: {
  src: string;
  alt: string;
  fallbackLabel?: string;
  /** Размеры контейнера, например `aspect-[4/5] w-full`. */
  className?: string;
}) {
  const backdrop = mediaUrl(src);

  return (
    <div className={`relative overflow-hidden bg-graphite-950 ${className}`}>
      {backdrop && (
        <div
          aria-hidden="true"
          className="absolute inset-0 scale-110 bg-cover bg-center opacity-40 blur-2xl"
          style={{ backgroundImage: `url("${backdrop}")` }}
        />
      )}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-graphite-950/60 via-transparent to-transparent" />
      <SmartImage
        src={src}
        alt={alt}
        fallbackLabel={fallbackLabel}
        className="relative z-10 h-full w-full object-contain"
      />
    </div>
  );
}
