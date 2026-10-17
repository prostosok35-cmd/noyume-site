import { useCallback, useState } from 'react';
import { Check, Download, Loader2, Lock, Sparkles } from 'lucide-react';
import { useLang } from '@/context/LanguageContext';
import type { Pack } from '@/data/content';
import { buildFilename, downloadImage } from '@/utils/download';
import SmartImage from './SmartImage';

interface PackPreviewGridProps {
  pack: Pack;
  characterName?: string;
  onBuy: () => void;
}

type SlotState = 'idle' | 'saving' | 'done' | 'opened' | 'failed';

export default function PackPreviewGrid({ pack, characterName, onBuy }: PackPreviewGridProps) {
  const { t } = useLang();
  const [states, setStates] = useState<Record<number, SlotState>>({});
  const [bulk, setBulk] = useState<{ running: boolean; done: number }>({ running: false, done: 0 });

  const freeImages = pack.gallery;
  // All pack images are locked — previews are a separate free bonus, not a subset.
  const lockedCount = pack.imageCount;
  const fileBase = `${characterName ?? 'noyume'}-pack-${String(pack.number).padStart(2, '0')}`;

  const saveOne = useCallback(
    async (index: number) => {
      setStates((prev) => ({ ...prev, [index]: 'saving' }));
      const url = freeImages[index];
      const result = await downloadImage(url, buildFilename(fileBase, index, url));
      setStates((prev) => ({ ...prev, [index]: result === 'downloaded' ? 'done' : result }));
    },
    [freeImages, fileBase]
  );

  const saveAll = useCallback(async () => {
    if (bulk.running || freeImages.length === 0) return;
    setBulk({ running: true, done: 0 });
    for (let i = 0; i < freeImages.length; i += 1) {
      await saveOne(i);
      setBulk({ running: true, done: i + 1 });
    }
    setBulk({ running: false, done: freeImages.length });
    window.setTimeout(() => setBulk({ running: false, done: 0 }), 2400);
  }, [bulk.running, freeImages.length, saveOne]);

  const allSaved = bulk.done === freeImages.length && bulk.done > 0;
  const bulkLabel = bulk.running
    ? t.packs.downloadingCount
        .replace('{done}', String(bulk.done))
        .replace('{total}', String(freeImages.length))
    : allSaved
    ? t.packs.downloaded
    : t.packs.downloadAllFree;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h2 className="section-title">{t.packDetail.previewGallery}</h2>
          <p className="mt-1 text-sm text-graphite-400">
            {t.packDetail.freeAvailable
              .replace('{free}', String(pack.previewCount))
              .replace('{total}', String(pack.imageCount))}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={onBuy}
            className="btn-primary text-xs"
          >
            <Sparkles size={14} />
            {t.packDetail.unlockFor.replace('{price}', String(pack.price))}
          </button>
          <button onClick={saveAll} className={`btn-outline text-xs ${allSaved ? 'border-green-400/50 text-green-300' : ''}`}>
            {bulk.running ? (
              <Loader2 size={14} className="animate-spin" />
            ) : allSaved ? (
              <Check size={14} />
            ) : (
              <Download size={14} />
            )}
            {bulkLabel}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
        {freeImages.map((img, i) => {
          const state = states[i] ?? 'idle';
          const saved = state === 'done' || state === 'opened';
          return (
            <div
              key={`${img}-${i}`}
              className="reveal relative card overflow-hidden aspect-[4/3] group"
              style={{ transitionDelay: `${(i % 3) * 80}ms` }}
            >
              <SmartImage
                src={img}
                alt={`${characterName ?? 'Pack'} preview ${i + 1}`}
                fallbackLabel={`Preview ${i + 1}`}
                className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
              />
              <span className="absolute top-2 left-2 badge bg-green-500/20 text-green-200 border border-green-400/30 backdrop-blur-sm text-[10px]">
                {t.packs.freeTag}
              </span>

              <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 p-2 bg-gradient-to-t from-graphite-950/90 to-transparent">
                <span className="text-[10px] text-graphite-300">
                  {t.packDetail.previewN.replace('{n}', String(i + 1))}
                </span>
                <button
                  onClick={() => saveOne(i)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-medium border backdrop-blur-sm transition-all duration-300 active:scale-95 ${
                    saved
                      ? 'border-green-400/50 bg-green-500/20 text-green-100'
                      : 'border-white/20 bg-graphite-900/70 text-white hover:bg-yume-500/30 hover:border-yume-400/60'
                  }`}
                >
                  {state === 'saving' ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : saved ? (
                    <Check size={12} />
                  ) : (
                    <Download size={12} />
                  )}
                  {state === 'saving'
                    ? t.packs.downloading
                    : state === 'done'
                    ? t.packs.downloaded
                    : state === 'opened'
                    ? t.packs.downloadOpened
                    : state === 'failed'
                    ? t.packs.downloadFailed
                    : t.packs.downloadPreview}
                </button>
              </div>
            </div>
          );
        })}

        {Array.from({ length: Math.min(lockedCount, 3) }).map((_, i) => (
          <div
            key={`locked-${i}`}
            className="reveal relative card overflow-hidden aspect-[4/3] group"
            style={{ transitionDelay: `${((i + freeImages.length) % 3) * 80}ms` }}
          >
            <SmartImage
              src={pack.cover}
              alt={t.packDetail.lockedTitle}
              fallbackLabel={t.packDetail.lockedTitle}
              className="w-full h-full object-cover scale-110 blur-md brightness-[0.35] select-none pointer-events-none"
            />
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-center px-3">
              <Lock size={18} className="text-graphite-300" />
              <span className="text-xs text-graphite-300">
                {i === 2 ? `+${lockedCount - 2} ${t.packDetail.more}` : t.packDetail.lockedItem}
              </span>
            </div>
          </div>
        ))}
      </div>

      <p className="mt-3 text-xs text-graphite-500">
        {t.packDetail.lockedHint
          .replace('{count}', String(pack.imageCount))
          .replace(
            '{quality}',
            t.quality[pack.quality as keyof typeof t.quality] ?? ''
          )}
      </p>
    </div>
  );
}
