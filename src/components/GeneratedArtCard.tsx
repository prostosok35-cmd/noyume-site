import { AudioLines, Download, Image as ImageIcon, Wand2 } from 'lucide-react';
import { useRouter } from '@/router/Router';
import { useLang } from '@/context/LanguageContext';
import { useAdultMode } from '@/context/AdultModeContext';
import type { GeneratedArt } from '@/data/generations';
import { downloadFile, mediaExtension } from '@/utils/download';

interface GeneratedArtCardProps {
  art: GeneratedArt;
}

/** Карточка в ленте генераций (ТЗ Т-4): «Сделать так же» = префилл модели в студию. */
export default function GeneratedArtCard({ art }: GeneratedArtCardProps) {
  const { t } = useLang();
  const { navigate } = useRouter();
  const { adult } = useAdultMode();

  const download = () => {
    const kind = art.kind === 'image' || art.kind === 'video' ? art.kind : 'audio';
    const ext = mediaExtension(kind, art.imageUrl);
    void downloadFile(art.imageUrl, `noyume-${art.kind}-${Date.now()}${ext}`);
  };

  // Ревью-правило (план 2026-10-15): 18+ генерация не показывается вне adult-режима.
  return (
    <div
      aria-hidden={!adult && art.rating === 'adult'}
      className={`group relative rounded-2xl border border-white/10 bg-graphite-900/60 overflow-hidden ${
        !adult && art.rating === 'adult' ? 'hidden' : ''
      }`}
    >
      {art.kind === 'image' ? (
        <img
          src={art.imageUrl}
          alt={art.prompt}
          className="aspect-square w-full object-cover"
          loading="lazy"
        />
      ) : art.kind === 'video' ? (
        <video
          src={art.imageUrl}
          className="aspect-square w-full object-cover"
          muted
          loop
          playsInline
          controls
          preload="metadata"
        />
      ) : (
        <div className="flex aspect-square w-full flex-col items-center justify-center gap-3 bg-graphite-950/80 px-4 text-center">
          <AudioLines size={36} className="text-yume-300" />
          <p className="line-clamp-2 text-xs text-graphite-300">{art.prompt}</p>
          <audio src={art.imageUrl} controls className="w-full" preload="metadata" />
        </div>
      )}
      <div className="absolute top-2 left-2 flex gap-1.5">
        {art.fromGallery && (
          <span className="rounded bg-yume-500/80 px-1.5 py-0.5 text-[10px] font-bold text-white">
            <ImageIcon size={9} className="mr-0.5 inline" />
            {t.feed.galleryBadge}
          </span>
        )}
        {art.rating === 'adult' && adult && (
          <span className="rounded px-1.5 py-0.5 text-[10px] font-bold bg-red-500/80 text-white">
            18+
          </span>
        )}
      </div>
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-graphite-950/95 to-transparent p-3 pt-8">
        <div className="flex items-center gap-2">
          <p className="min-w-0 flex-1 truncate text-xs text-graphite-400">
            {art.modelId}
            {art.chargedY > 0 ? ` · −${art.chargedY} Y` : ''}
          </p>
          <button
            onClick={download}
            className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-white/10 px-2 py-1 text-[11px] text-graphite-200 transition-colors hover:border-yume-400/40 hover:bg-yume-500/10 hover:text-white"
            title={t.gen.download}
            aria-label={t.gen.download}
          >
            <Download size={12} />
            {t.gen.download}
          </button>
        </div>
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
