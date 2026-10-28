import { useEffect, useRef, useState, type ImgHTMLAttributes } from 'react';
import { ImageOff } from 'lucide-react';
import { mediaUrl } from '@/utils/media';

interface SmartImageProps extends ImgHTMLAttributes<HTMLImageElement> {
  src: string;
  alt: string;
  fallbackLabel?: string;
}

export default function SmartImage({
  src,
  alt,
  fallbackLabel,
  className,
  ...imgProps
}: SmartImageProps) {
  const resolvedSrc = mediaUrl(src);
  const [errored, setErrored] = useState(false);
  /** Плавное проявление (AnyChars): картинка отрисовывается после загрузки,
   * а не «резко появляется» посреди загрузки. */
  const [loaded, setLoaded] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  // Новый src — новая загрузка: сбрасываем и снова даём проявиться.
  useEffect(() => {
    setLoaded(false);
  }, [resolvedSrc]);

  // Картинка могла загрузиться из кеша раньше подписки на onLoad.
  useEffect(() => {
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) setLoaded(true);
  }, [resolvedSrc]);

  if (errored || !resolvedSrc) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-graphite-700/60 to-graphite-900/60 ${className ?? ''}`}
        role="img"
        aria-label={alt}
      >
        <ImageOff size={24} className="text-graphite-500 mb-2" />
        <span className="text-xs text-graphite-500 px-4 text-center">
          {fallbackLabel ?? alt}
        </span>
      </div>
    );
  }

  return (
    <img
      ref={imgRef}
      src={resolvedSrc}
      alt={alt}
      loading="lazy"
      onLoad={() => setLoaded(true)}
      onError={() => setErrored(true)}
      className={`img-fade ${loaded ? 'is-loaded' : ''} ${className ?? ''}`}
      {...imgProps}
    />
  );
}
