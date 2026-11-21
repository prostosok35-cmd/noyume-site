import { useState } from 'react';
import {
  ArrowLeft,
  Images,
  Lock,
  ShoppingBag,
  Check,
  X,
  Sparkles,
} from 'lucide-react';
import { useRouter } from '@/router/Router';
import { useLang } from '@/context/LanguageContext';
import { useCatalog } from '@/context/CatalogContext';
import { useAdultMode } from '@/context/AdultModeContext';
import { rarityStars, rarityInfo, type Rarity } from '@/data/content';
import SmartImage from '@/components/SmartImage';
import PackCard from '@/components/PackCard';
import PackPreviewGrid from '@/components/PackPreviewGrid';
import AgeConfirmModal from '@/components/AgeConfirmModal';

interface PackDetailProps {
  packId: string;
}

export default function PackDetail({ packId }: PackDetailProps) {
  const { navigate, params } = useRouter();
  const { t } = useLang();
  const { adult, enable } = useAdultMode();
  // ?buy=1 — arrives from an artwork pin; open the checkout immediately.
  const [checkoutOpen, setCheckoutOpen] = useState(params.buy === '1');
  const [ageOpen, setAgeOpen] = useState(false);
  const { packs, characters, worlds } = useCatalog();
  const pack = packs.find((p) => p.id === packId);

  if (!pack) {
    return (
      <div className="relative z-10 px-4 pt-24 pb-12 max-w-4xl mx-auto text-center">
        <p className="text-graphite-400">{t.packDetail.notFound}</p>
        <button onClick={() => navigate('packs')} className="btn-outline mt-4">
          <ArrowLeft size={16} />
          {t.packs.title}
        </button>
      </div>
    );
  }

  const character = characters.find((c) => c.id === pack.characterId);
  const world = worlds.find((w) => w.id === pack.worldId);
  const worldName = world
    ? ((t.worlds as Record<string, string>)[world.nameKey] ?? world.nameKey)
    : '';
  const rInfo = rarityInfo[pack.rarity as Rarity];
  const rarityName = t.rarity[rInfo.nameKey];
  const rarityColor =
    pack.rarity === 1
      ? 'text-graphite-300'
      : pack.rarity === 2
      ? 'text-yume-300'
      : 'text-blossom-300';
  const relatedPacks = packs.filter(
    (p) => p.characterId === pack.characterId && p.id !== pack.id
  );

  // 18+ пак: без взрослого режима не показываем ни обложку, ни превью.
  if (pack.isAdult && !adult) {
    return (
      <div className="relative z-10 px-4 sm:px-6 lg:px-8 pt-24 pb-12">
        <div className="max-w-3xl mx-auto">
          <button onClick={() => navigate('packs')} className="btn-outline mb-6 text-xs">
            <ArrowLeft size={14} /> {t.packs.title}
          </button>
          <div className="relative rounded-2xl overflow-hidden border border-white/10 min-h-[420px]">
            <SmartImage
              src={pack.cover}
              alt={t.packs.adultLocked}
              fallbackLabel="18+"
              className="absolute inset-0 w-full h-full object-cover blur-2xl scale-110 opacity-60"
            />
            <div className="absolute inset-0 bg-graphite-950/60" />
            <div className="relative flex flex-col items-center justify-center text-center p-8 min-h-[420px]">
              <span className="badge bg-red-500/80 text-white border border-red-300/30 mb-3">18+</span>
              <h1 className="font-display text-2xl font-bold text-white">
                {character?.name ?? 'Pack'} #{String(pack.number).padStart(2, '0')}
              </h1>
              <p className="mt-2 text-sm text-graphite-300 max-w-sm">{t.packs.adultLocked}</p>
              <button onClick={() => setAgeOpen(true)} className="btn-primary mt-6 text-sm">
                {t.age.enable}
              </button>
            </div>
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

  return (
    <div className="relative z-10 px-4 sm:px-6 lg:px-8 pt-24 pb-12">
      <div className="max-w-6xl mx-auto">
        <button
          onClick={() =>
            character
              ? navigate('character', { characterId: character.id })
              : navigate('packs')
          }
          className="reveal btn-outline mb-6 text-xs"
        >
          <ArrowLeft size={14} />
          {t.packDetail.backToCharacter} {character?.name ?? t.packs.title}
        </button>

        {/* Breadcrumb */}
        <div className="reveal flex items-center gap-2 text-xs text-graphite-500 mb-6">
          <button onClick={() => navigate('packs')} className="hover:text-yume-300 transition-colors">
            {t.packs.title}
          </button>
          <span>/</span>
          {world && (
            <>
              <button
                onClick={() => navigate('world', { worldId: world.id })}
                className="hover:text-yume-300 transition-colors"
              >
                {worldName}
              </button>
              <span>/</span>
            </>
          )}
          {character && (
            <>
              <button
                onClick={() => navigate('character', { characterId: character.id })}
                className="hover:text-yume-300 transition-colors"
              >
                {character.name}
              </button>
              <span>/</span>
            </>
          )}
          <span className="text-graphite-300">
            {rarityStars(pack.rarity as Rarity)} {rarityName} #{String(pack.number).padStart(2, '0')}
          </span>
        </div>

        {/* Cover + Info */}
        <div className="grid lg:grid-cols-2 gap-8">
          {/* Cover */}
          <div className="reveal">
            <div className="relative aspect-[4/5] rounded-2xl overflow-hidden border border-white/10 shadow-2xl shadow-yume-500/10">
              <SmartImage
                src={pack.cover}
                alt={`${rarityName} #${String(pack.number).padStart(2, '0')}`}
                fallbackLabel={character?.name ?? 'Pack'}
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-graphite-950/50 to-transparent" />
              <span className={`absolute top-4 right-4 badge border backdrop-blur-sm ${rarityColor} bg-graphite-950/70 border-white/10`}>
                {rarityStars(pack.rarity as Rarity)} {rarityName}
              </span>
            </div>
          </div>

          {/* Info */}
          <div className="reveal flex flex-col">
            <p className={`text-sm font-medium ${rarityColor}`}>
              {rarityStars(pack.rarity as Rarity)} {rarityName} #{String(pack.number).padStart(2, '0')}
            </p>
            <h1 className="font-display text-2xl md:text-3xl font-bold text-white mt-1">
              {character?.name ?? 'Pack'}
            </h1>
            <p className="mt-1 text-graphite-400">{worldName}</p>

            <p className="mt-5 text-graphite-300 leading-relaxed">
              {pack.description}
            </p>

            {/* Характеристики из админки: пары «название → значение», как
                на карточке товара в маркетплейсе. Пустые строки не выводим. */}
            {pack.attributes && pack.attributes.length > 0 && (
              <div className="mt-6 overflow-hidden rounded-xl border border-white/10 bg-graphite-900/50">
                <p className="border-b border-white/5 px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-graphite-400">
                  {t.packDetail.specs}
                </p>
                <dl className="divide-y divide-white/5">
                  {pack.attributes.map((attr, i) => (
                    <div
                      key={`${attr.label}-${i}`}
                      className="flex items-start justify-between gap-4 px-4 py-2.5 text-sm"
                    >
                      <dt className="text-graphite-400">{attr.label}</dt>
                      <dd className="text-right font-medium text-graphite-100">{attr.value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}

            <div className="mt-6 grid grid-cols-2 gap-3">
              <div className="card p-4">
                <div className="flex items-center gap-2 text-graphite-400 text-xs mb-1">
                  <Images size={14} />
                  {t.packDetail.images}
                </div>
                <span className="text-white font-semibold">
                  {pack.imageCount}
                </span>
              </div>
              <div className="card p-4">
                <div className="flex items-center gap-2 text-graphite-400 text-xs mb-1">
                  <Sparkles size={14} />
                  {t.packDetail.quality}
                </div>
                <span className="text-white font-semibold">
                  {t.quality[pack.quality]}
                </span>
              </div>
            </div>

            <div className="mt-6 flex items-center justify-between p-5 card">
              <div>
                <p className="text-xs text-graphite-400">{t.packDetail.price}</p>
                <p className="text-2xl font-bold text-yume-300">
                  {pack.price} ₽
                </p>
              </div>
              <button
                onClick={() => setCheckoutOpen(true)}
                className="btn-primary"
              >
                <ShoppingBag size={16} />
                {t.packDetail.buyPack}
              </button>
            </div>

            <p className="mt-3 text-xs text-graphite-500 flex items-center gap-1.5">
              <Check size={12} className="text-green-400" />
              {t.packDetail.demoOnly}
            </p>
          </div>
        </div>

        {/* Preview Gallery — free downloads + locked full pack */}
        <div className="mt-12">
          <PackPreviewGrid
            pack={pack}
            characterName={character?.name}
            onBuy={() => setCheckoutOpen(true)}
          />
        </div>

        {/* Related packs */}
        {relatedPacks.length > 0 && (
          <div className="mt-14">
            <h2 className="section-title mb-4">{t.packs.related}</h2>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {relatedPacks.map((related, i) => (
                <div
                  key={related.id}
                  className="reveal"
                  style={{ transitionDelay: `${(i % 3) * 80}ms` }}
                >
                  <PackCard
                    pack={related}
                    characterName={character?.name}
                    onOpen={() => navigate('pack-detail', { id: related.id })}
                  />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Demo checkout dialog */}
      {checkoutOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto overscroll-contain bg-graphite-950/70 p-4 backdrop-blur-sm animate-fade-in"
          onClick={() => setCheckoutOpen(false)}
        >
          <div
            className="card my-auto w-full max-w-sm p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-lg font-bold text-white">
                {t.packDetail.checkout}
              </h3>
              <button
                onClick={() => setCheckoutOpen(false)}
                className="p-1.5 rounded-lg text-graphite-400 hover:text-white transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex items-center gap-3 p-3 rounded-xl bg-graphite-800/60 mb-4">
              <div className="w-14 h-14 rounded-lg overflow-hidden border border-white/10 shrink-0">
                <SmartImage
                  src={pack.cover}
                  alt={character?.name ?? 'Pack'}
                  fallbackLabel={character?.name ?? 'Pack'}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="min-w-0">
                <p className="text-sm text-white font-medium truncate">
                  {rarityStars(pack.rarity as Rarity)} {rarityName} #{String(pack.number).padStart(2, '0')}
                </p>
                <p className="text-xs text-graphite-400">
                  {pack.imageCount} {t.character.images} &bull; {t.quality[pack.quality]}
                </p>
              </div>
            </div>

            <ul className="space-y-2 mb-4">
              <li className="flex items-center gap-2 text-xs text-graphite-300">
                <Check size={12} className="text-green-400 shrink-0" />
                {t.packDetail.includedFree.replace('{count}', String(pack.previewCount))}
              </li>
              <li className="flex items-center gap-2 text-xs text-graphite-300">
                <Check size={12} className="text-green-400 shrink-0" />
                {t.packDetail.includedFull
                  .replace('{count}', String(pack.imageCount))
                  .replace(
                    '{quality}',
                    t.quality[pack.quality as keyof typeof t.quality] ?? ''
                  )}
              </li>
              <li className="flex items-center gap-2 text-xs text-graphite-300">
                <Check size={12} className="text-green-400 shrink-0" />
                {t.packDetail.includedFiles}
              </li>
              <li className="flex items-center gap-2 text-xs text-graphite-500">
                <Sparkles size={12} className="text-yume-400 shrink-0" />
                {t.packDetail.telegramSoon}
              </li>
            </ul>

            <div className="flex items-center justify-between mb-4">
              <span className="text-graphite-400 text-sm">{t.packDetail.total}</span>
              <span className="text-xl font-bold text-yume-300">
                {pack.price} ₽
              </span>
            </div>

            <button className="btn-primary w-full" disabled>
              <ShoppingBag size={16} />
              {t.packDetail.pay.replace('{price}', String(pack.price))}
            </button>

            <p className="mt-3 text-xs text-graphite-500 text-center flex items-center justify-center gap-1.5">
              <Lock size={10} />
              {t.packDetail.payDisabled}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
