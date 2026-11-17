import { useState } from 'react';
import { ArrowLeft, Download, Check, Images, Loader2, Lock, Package } from 'lucide-react';
import { useRouter } from '@/router/Router';
import { useLang } from '@/context/LanguageContext';
import { useCatalog } from '@/context/CatalogContext';
import { useAdultMode } from '@/context/AdultModeContext';
import { rarityStars, rarityInfo, type Rarity } from '@/data/content';
import { buildFilename, downloadImage } from '@/utils/download';
import SmartImage from '@/components/SmartImage';
import AgeConfirmModal from '@/components/AgeConfirmModal';

interface ArtworkDetailProps {
  artworkId: string;
}

export default function ArtworkDetail({ artworkId }: ArtworkDetailProps) {
  const { navigate } = useRouter();
  const { t } = useLang();
  const { adult, enable } = useAdultMode();
  const { artworks, packs, characters, worlds } = useCatalog();
  const artwork = artworks.find((a) => a.id === artworkId);

  // Bulk save of all free previews of the artwork's pack: running index + status.
  const [saving, setSaving] = useState<'idle' | 'running' | 'done'>('idle');
  const [ageOpen, setAgeOpen] = useState(false);

  if (!artwork) {
    return (
      <div className="relative z-10 px-4 pt-24 pb-12 max-w-4xl mx-auto text-center">
        <p className="text-graphite-400">{t.artwork.notFound}</p>
        <button onClick={() => navigate('animeart')} className="btn-outline mt-4">
          <ArrowLeft size={16} />
          {t.artwork.back}
        </button>
      </div>
    );
  }

  if (artwork.isAdult && !adult) {
    return (
      <div className="relative z-10 px-4 pt-24 pb-12 max-w-3xl mx-auto">
        <button onClick={() => navigate('animeart')} className="btn-outline mb-6 text-xs">
          <ArrowLeft size={14} /> {t.artwork.back}
        </button>
        <div className="relative rounded-2xl overflow-hidden border border-white/10 min-h-[360px]">
          <SmartImage
            src={artwork.image}
            alt="18+"
            fallbackLabel="18+"
            className="absolute inset-0 w-full h-full object-cover blur-2xl scale-110 opacity-60"
          />
          <div className="absolute inset-0 bg-graphite-950/55" />
          <div className="relative flex flex-col items-center justify-center text-center p-8 min-h-[360px]">
            <span className="badge bg-red-500/80 text-white border border-red-300/30 mb-3">18+</span>
            <p className="text-white font-semibold max-w-sm">{t.packs.adultLocked}</p>
            <button onClick={() => setAgeOpen(true)} className="btn-primary mt-5 text-sm">
              {t.age.enable}
            </button>
          </div>
        </div>
        <AgeConfirmModal
          open={ageOpen}
          onAccept={() => {
            enable(true);
            setAgeOpen(false);
          }}
          onClose={() => setAgeOpen(false)}
        />
      </div>
    );
  }

  const pack = artwork.packId ? packs.find((p) => p.id === artwork.packId) : undefined;
  const character = pack ? characters.find((c) => c.id === pack.characterId) : undefined;
  const world = pack ? worlds.find((w) => w.id === pack.worldId) : undefined;
  const worldName = world
    ? ((t.worlds as Record<string, string>)[world.nameKey] ?? world.nameKey)
    : '';

  const downloadAllFree = async () => {
    if (!pack || saving === 'running') return;
    setSaving('running');
    const fileBase = `${character?.name ?? 'noyume'}-pack-${String(pack.number).padStart(2, '0')}`;
    for (let i = 0; i < pack.gallery.length; i += 1) {
      const url = pack.gallery[i];
      await downloadImage(url, buildFilename(fileBase, i, url));
    }
    setSaving('done');
    window.setTimeout(() => setSaving('idle'), 2400);
  };

  const openPackPage = () => {
    if (!pack) return;
    navigate('pack-detail', { id: pack.id, buy: '1' });
  };

  return (
    <div className="relative z-10 px-4 sm:px-6 lg:px-8 pt-24 pb-12">
      <div className="max-w-5xl mx-auto">
        <div className="grid lg:grid-cols-5 gap-8 items-start">

          {/* Large image — the pin itself */}
          <div className="reveal lg:col-span-3">
            <div className="relative rounded-2xl overflow-hidden border border-white/10 shadow-2xl shadow-yume-500/10">
              <SmartImage
                src={artwork.image}
                alt={artwork.title}
                fallbackLabel={artwork.title}
                className="w-full h-auto object-cover"
              />
            </div>
          </div>

          {/* Info — minimal: title, one breadcrumb line, ONE primary action + buy */}
          <div className="reveal lg:col-span-2 flex flex-col">
            <p className="text-xs text-graphite-500">
              {artwork.category}
              {pack && character ? ` · ${worldName} · ${character.name}` : ''}
            </p>
            <h1 className="font-display text-2xl md:text-3xl font-bold text-white mt-1">
              {artwork.title}
            </h1>
            <p className="mt-1 text-graphite-400">{artwork.character}</p>

            {pack && (
              <div className="mt-6 card p-5">
                <div className="flex items-center gap-3">
                  <div className="w-14 h-14 rounded-xl overflow-hidden border border-white/10 shrink-0">
                    <SmartImage
                      src={pack.cover}
                      alt={character?.name ?? 'Pack'}
                      fallbackLabel={character?.name ?? 'Pack'}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="min-w-0">
                    <p className="text-white font-medium text-sm truncate">
                      {rarityStars(pack.rarity as Rarity)} {t.rarity[rarityInfo[pack.rarity as Rarity].nameKey]} #{String(pack.number).padStart(2, '0')}
                    </p>
                    <p className="text-xs text-graphite-400 mt-0.5 flex items-center gap-1">
                      <Images size={11} />
                      {pack.imageCount} {t.artwork.imagesInPack} &bull; {t.quality[pack.quality as keyof typeof t.quality]}
                    </p>
                  </div>
                </div>

                {/* Action stack: free bulk download OR buy */}
                {saving === 'done' ? (
                  <button
                    onClick={downloadAllFree}
                    className="mt-4 w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-semibold border border-green-400/50 bg-green-500/20 text-green-200 transition-all active:scale-[0.98]"
                  >
                    <Check size={16} />
                    {t.packs.downloaded}
                  </button>
                ) : (
                  <button
                    onClick={downloadAllFree}
                    disabled={saving === 'running'}
                    className="mt-4 w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-semibold bg-white text-graphite-950 transition-all hover:bg-yume-100 active:scale-[0.98] disabled:opacity-70"
                  >
                    {saving === 'running' ? (
                      <Loader2 size={16} className="animate-spin" />
                    ) : (
                      <Download size={16} />
                    )}
                    {t.packs.downloadAllFree} ({pack.gallery.length})
                  </button>
                )}

                <button
                  onClick={openPackPage}
                  className="mt-2.5 w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-semibold bg-yume-500 text-yume-950 transition-all hover:bg-yume-400 active:scale-[0.98]"
                >
                  <Package size={16} />
                  {t.packDetail.buyPack} &middot; {pack.price} ₽
                </button>

                <p className="mt-3 text-[11px] text-graphite-500 flex items-center gap-1.5">
                  <Lock size={10} className="shrink-0" />
                  {t.packDetail.lockedHint
                    .replace('{count}', String(pack.imageCount))
                    .replace('{quality}', t.quality[pack.quality as keyof typeof t.quality] ?? '')}
                </p>
              </div>
            )}

            {!pack && (
              <p className="mt-6 text-sm text-graphite-300">{t.artwork.standalone}</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
