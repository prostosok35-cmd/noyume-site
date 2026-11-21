import type { Artwork } from '@/data/content';
import { useLang } from '@/context/LanguageContext';
import { useAdultMode } from '@/context/AdultModeContext';
import { Download, Package } from 'lucide-react';
import SmartImage from './SmartImage';

interface ArtworkCardProps {
  artwork: Artwork;
  onClick?: () => void;
  /** Показать картинку целиком, без обрезки под фиксированную пропорцию. */
  fullImage?: boolean;
}

export default function ArtworkCard({ artwork, onClick, fullImage = false }: ArtworkCardProps) {
  const { t } = useLang();
  const { adult } = useAdultMode();
  // Превью 18+ пака не показываем в общей ленте без взрослого режима.
  if (artwork.isAdult && !adult) return null;
  const aspectClass = fullImage
    ? 'bg-graphite-950/50'
    : artwork.aspect === 'portrait'
    ? 'aspect-[3/4]'
    : artwork.aspect === 'landscape'
    ? 'aspect-[16/10]'
    : 'aspect-square';

  return (
    <button
      onClick={onClick}
      className="group relative block w-full overflow-hidden rounded-2xl border border-white/10 shadow-lg shadow-black/20 text-left active:scale-[0.98] transition-transform cursor-zoom-in"
    >
      <div className={`relative overflow-hidden ${aspectClass}`}>
        <SmartImage
          src={artwork.image}
          alt={artwork.title}
          fallbackLabel={artwork.title}
          className={
            fullImage
              ? 'block h-auto min-h-[160px] max-h-[80vh] w-full object-contain'
              : 'w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.04]'
          }
        />
        <div className="absolute inset-0 bg-gradient-to-t from-graphite-950/85 via-graphite-950/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300" />

        {/* Hover overlay: one clear action */}
        <div className="absolute inset-x-0 bottom-0 p-3 flex items-center justify-between gap-2 opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-300">
          <span className="text-xs font-medium text-white truncate">
            {artwork.title}
          </span>
          {artwork.isPreview ? (
            <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-yume-500 text-yume-950 text-[11px] font-semibold">
              <Download size={12} />
              {t.packs.downloadPreview}
            </span>
          ) : (
            <span className="shrink-0 p-1.5 rounded-lg bg-yume-500 text-yume-950">
              <Package size={14} />
            </span>
          )}
        </div>

        {/* Static badges (subtle, only pack affiliation marks the pin) */}
        {artwork.isPreview && (
          <span className="absolute top-2.5 left-2.5 badge bg-graphite-950/70 text-graphite-200 border border-white/10 backdrop-blur-sm text-[10px] opacity-90 group-hover:opacity-0 transition-opacity duration-200">
            {t.artwork.preview}
          </span>
        )}
      </div>
    </button>
  );
}
