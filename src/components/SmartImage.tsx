import { useState, type ImgHTMLAttributes } from 'react';
import { ImageOff } from 'lucide-react';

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
  const [errored, setErrored] = useState(false);

  if (errored || !src) {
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
      src={src}
      alt={alt}
      loading="lazy"
      onError={() => setErrored(true)}
      className={className}
      {...imgProps}
    />
  );
}
