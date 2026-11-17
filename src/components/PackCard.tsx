import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { Download, Images, Lock, Unlock } from 'lucide-react';
import { useLang } from '@/context/LanguageContext';
import { useAdultMode } from '@/context/AdultModeContext';
import { rarityInfo, rarityStars, type Pack, type Rarity } from '@/data/content';
import { buildFilename, downloadImage, type DownloadResult } from '@/utils/download';
import SmartImage from './SmartImage';

interface PackCardProps {
  pack: Pack;
  characterName?: string;
  onOpen: () => void;
}

const CYCLE_MS = 950;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export default function PackCard({ pack, characterName, onOpen }: PackCardProps) {
  const { t } = useLang();
  const { adult } = useAdultMode();
  const locked = pack.isAdult && !adult;
  const [hovered, setHovered] = useState(false);
  const [active, setActive] = useState(0);
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const [saveState, setSaveState] = useState<DownloadResult | 'saving' | null>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const resetTimer = useRef<number | null>(null);

  const gallery = useMemo(
    () => (pack.gallery.length > 0 ? pack.gallery.slice(0, 5) : [pack.cover]),
    [pack.gallery, pack.cover]
  );

  const rInfo = rarityInfo[pack.rarity as Rarity];
  const rarityName = t.rarity[rInfo.nameKey];
  const rarityColor =
    pack.rarity === 1
      ? 'text-graphite-200'
      : pack.rarity === 2
      ? 'text-yume-300'
      : 'text-blossom-300';
  const freeCount = pack.previewCount;

  // Cycle through the references while the pack is hovered or focused.
  useEffect(() => {
    if (!hovered || gallery.length < 2 || prefersReducedMotion()) return;
    const id = window.setInterval(() => {
      setActive((current) => (current + 1) % gallery.length);
    }, CYCLE_MS);
    return () => window.clearInterval(id);
  }, [hovered, gallery.length]);

  useEffect(() => {
    return () => {
      if (resetTimer.current) window.clearTimeout(resetTimer.current);
    };
  }, []);

  const handleEnter = () => {
    if (resetTimer.current) {
      window.clearTimeout(resetTimer.current);
      resetTimer.current = null;
    }
    setHovered(true);
  };

  const handleLeave = () => {
    setHovered(false);
    setTilt({ x: 0, y: 0 });
    // Small delay so the first reference stays visible while the pointer
    // travels to a neighbouring card.
    resetTimer.current = window.setTimeout(() => setActive(0), 250);
  };

  const handleMove = (event: MouseEvent<HTMLDivElement>) => {
    if (prefersReducedMotion()) return;
    const bounds = frameRef.current?.getBoundingClientRect();
    if (!bounds) return;
    const x = (event.clientX - bounds.left) / bounds.width - 0.5;
    const y = (event.clientY - bounds.top) / bounds.height - 0.5;
    setTilt({ x, y });
  };

  const handleDownloadPreview = useCallback(
    async (event: MouseEvent) => {
      event.stopPropagation();
      if (saveState === 'saving') return;
      setSaveState('saving');
      const result = await downloadImage(
        gallery[0],
        buildFilename(`${characterName ?? 'noyume'}-${pack.id}-preview`, 0, gallery[0])
      );
      setSaveState(result);
      window.setTimeout(() => setSaveState(null), 2400);
    },
    [saveState, gallery, characterName, pack.id]
  );

  const saveLabel =
    saveState === 'saving'
      ? t.packs.downloading
      : saveState === 'downloaded'
      ? t.packs.downloaded
      : saveState === 'opened'
      ? t.packs.downloadOpened
      : saveState === 'failed'
      ? t.packs.downloadFailed
      : t.packs.downloadPreview;

  return (
    <div
      className="card card-hover overflow-hidden group flex flex-col"
      onMouseEnter={handleEnter}
      onMouseLeave={handleLeave}
    >
      <div
        ref={frameRef}
        role="button"
        tabIndex={0}
        onClick={onOpen}
        onFocus={handleEnter}
        onBlur={handleLeave}
        onMouseMove={handleMove}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onOpen();
          }
        }}
        className="relative aspect-[4/3] overflow-hidden rounded-t-2xl cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-yume-400/60"
      >
        {gallery.map((src, i) => (
          <div
            key={`${src}-${i}`}
            className="absolute inset-0 transition-[opacity,transform] duration-700 ease-out will-change-transform"
            style={{
              opacity: i === active ? 1 : 0,
              transform: `scale(${i === active && hovered ? 1.08 : 1.02}) translate3d(${
                hovered ? tilt.x * 14 : 0
              }px, ${hovered ? tilt.y * 14 : 0}px, 0)`,
            }}
          >
            <SmartImage
              src={src}
              alt={`${characterName ?? 'Pack'} #${String(pack.number).padStart(2, '0')}`}
              fallbackLabel={characterName ?? 'Pack'}
              className={`w-full h-full object-cover transition-[filter] duration-300 ${
                locked ? 'blur-2xl scale-110' : ''
              }`}
            />
          </div>
        ))}

        <div className="absolute inset-0 bg-gradient-to-t from-graphite-950/85 via-graphite-950/20 to-transparent pointer-events-none" />

        {/* 18+ пак: превью скрыто до подтверждения возраста. */}
        {locked && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-graphite-950/55 text-center px-6 pointer-events-none">
            <span className="w-10 h-10 rounded-full bg-red-500/20 border border-red-400/40 flex items-center justify-center">
              <Lock size={18} className="text-red-300" />
            </span>
            <span className="badge bg-red-500/80 text-white border border-red-300/30">18+</span>
            <span className="text-xs text-white/90 max-w-[220px]">{t.packs.adultLocked}</span>
          </div>
        )}

        {/* Rarity + image count */}
        <span
          className={`absolute top-3 left-3 z-20 badge bg-graphite-950/70 backdrop-blur-sm border border-white/10 ${rarityColor}`}
        >
          {rarityStars(pack.rarity as Rarity)} {rarityName}
        </span>
        {pack.isAdult && (
          <span className="absolute top-10 left-3 z-20 badge bg-red-500/80 text-white border border-red-300/30">
            18+
          </span>
        )}
        <span className="absolute top-3 right-3 badge bg-graphite-950/70 text-graphite-200 backdrop-blur-sm border border-white/10">
          <Images size={10} className="mr-1" />
          {pack.imageCount}
        </span>

        {/* Reference progress */}
        {gallery.length > 1 && (
          <div className="absolute bottom-3 left-3 right-3 flex items-center gap-1.5 pointer-events-none">
            {gallery.map((_, i) => (
              <span
                key={i}
                className={`h-1 rounded-full transition-all duration-500 ${
                  i === active ? 'w-5 bg-yume-300' : 'w-1.5 bg-white/40'
                }`}
              />
            ))}
            <span className="ml-auto text-[10px] font-medium text-white/70">
              {hovered ? t.packs.refsShown : t.packs.hoverHint}
            </span>
          </div>
        )}

        {/* Free previews are a bonus outside the pack */}
        <span className="absolute bottom-9 right-3 badge bg-graphite-950/70 text-green-300 border border-green-400/20 backdrop-blur-sm text-[10px] opacity-0 group-hover:opacity-100 transition-opacity duration-300">
          <Unlock size={9} className="mr-1" />
          {freeCount} {t.packs.freePreviews}
        </span>
      </div>

      <div className="flex items-center justify-between gap-2 px-4 py-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-white truncate group-hover:text-yume-300 transition-colors">
            {characterName ?? 'Pack'} #{String(pack.number).padStart(2, '0')}
          </p>
          <p className="text-[11px] text-graphite-400">
            {t.quality[pack.quality]} &bull; {freeCount} {t.packs.freePreviews}
          </p>
        </div>
        <span className="text-lg font-bold text-yume-300 shrink-0">{pack.price} ₽</span>
      </div>

      <div className="flex items-center gap-2 px-4 pb-4">
        <button onClick={onOpen} className="btn-outline flex-1 text-xs py-2">
          {t.packs.openPack}
        </button>
        <button
          onClick={handleDownloadPreview}
          className={`btn-outline text-xs py-2 px-3 shrink-0 ${
            saveState === 'downloaded' ? 'border-green-400/50 text-green-300' : ''
          }`}
          title={t.packs.downloadPreview}
          aria-label={t.packs.downloadPreview}
        >
          <Download size={13} />
          <span className="hidden sm:inline">{saveLabel}</span>
        </button>
      </div>
    </div>
  );
}
