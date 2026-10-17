import { Wand2 } from 'lucide-react';
import { useRouter } from '@/router/Router';
import { useLang } from '@/context/LanguageContext';
import { useAdultMode } from '@/context/AdultModeContext';
import type { GeneratedArt } from '@/data/generations';

interface GeneratedArtCardProps {
  art: GeneratedArt;
}

/** Карточка в ленте генераций (ТЗ Т-4): «Сделать так же» = префилл модели в студию. */
export default function GeneratedArtCard({ art }: GeneratedArtCardProps) {
  const { t } = useLang();
  const { navigate } = useRouter();
  const { adult } = useAdultMode();

  // Ревью-правило (план 2026-10-15): 18+ генерация не показывается вне adult-режима.
  return (
    <div
      aria-hidden={!adult && art.rating === 'adult'}
      className={`group relative rounded-2xl border border-white/10 bg-graphite-900/60 overflow-hidden ${
        !adult && art.rating === 'adult' ? 'hidden' : ''
      }`}
    >
      <img
        src={art.imageUrl}
        alt={art.prompt}
        className="aspect-square w-full object-cover"
        loading="lazy"
      />
      <div className="absolute top-2 left-2 flex gap-1.5">
        {art.rating === 'adult' && adult && (
          <span className="rounded px-1.5 py-0.5 text-[10px] font-bold bg-red-500/80 text-white">
            18+
          </span>
        )}
      </div>
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-graphite-950/95 to-transparent p-3 pt-8">
        <p className="text-xs text-graphite-400 truncate">
          {art.modelId} · −{art.chargedY} Y
        </p>
        <button
          onClick={() => navigate('generate', { model: art.modelId })}
          className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold bg-yume-500/20 text-yume-200 hover:bg-yume-500/30 transition-colors"
        >
          <Wand2 size={12} />
          {t.feed.remake}
        </button>
      </div>
    </div>
  );
}
