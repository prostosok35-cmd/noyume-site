import { useState } from 'react';
import {
  ArrowLeft,
  Images,
  Package,
  ShoppingBag,
  Check,
  X,
  Lock,
  Sparkles,
} from 'lucide-react';
import { useRouter } from '@/router/Router';
import { useLang } from '@/context/LanguageContext';
import { useCatalog } from '@/context/CatalogContext';
import { calculateCollectionDiscount, totalImagesInCollection } from '@/data/content';
import SmartImage from '@/components/SmartImage';
import PackCard from '@/components/PackCard';

interface CharacterPageProps {
  characterId: string;
}

export default function CharacterPage({ characterId }: CharacterPageProps) {
  const { navigate } = useRouter();
  const { t } = useLang();
  const { worlds, characters, packs, collections } = useCatalog();
  const [checkoutCollectionId, setCheckoutCollectionId] = useState<string | null>(null);
  const character = characters.find((c) => c.id === characterId);

  if (!character) {
    return (
      <div className="relative z-10 px-4 pt-24 pb-12 max-w-4xl mx-auto text-center">
        <p className="text-graphite-400">{t.packs.moreCharacters}</p>
        <button onClick={() => navigate('packs')} className="btn-outline mt-4">
          <ArrowLeft size={16} />
          {t.packs.title}
        </button>
      </div>
    );
  }

  const world = worlds.find((w) => w.id === character.worldId);
  const worldName = world
    ? (t.worlds as Record<string, string>)[world.nameKey] ?? world.nameKey
    : '';
  const charPacks = packs.filter((p) => p.characterId === character.id);
  const imagesAcrossPacks = charPacks.reduce((sum, p) => sum + p.imageCount, 0);
  const fullCollections = collections.filter((c) => c.characterId === character.id);
  const checkoutCollection = fullCollections.find((c) => c.id === checkoutCollectionId) ?? null;

  return (
    <div className="relative z-10 px-4 sm:px-6 lg:px-8 pt-24 pb-12">
      <div className="max-w-7xl mx-auto">
        <button
          onClick={() => navigate('world', { worldId: character.worldId })}
          className="reveal btn-outline mb-6 text-xs"
        >
          <ArrowLeft size={14} />
          {t.character.backToWorld} {worldName}
        </button>

        {/* Character header */}
        <div className="reveal grid lg:grid-cols-3 gap-8 mb-10">
          {/* Cover */}
          <div className="lg:col-span-1">
            <div className="relative aspect-[4/5] rounded-2xl overflow-hidden border border-white/10 shadow-2xl shadow-yume-500/10">
              <SmartImage
                src={character.cover}
                alt={character.name}
                fallbackLabel={character.name}
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-graphite-950/50 to-transparent" />
            </div>
          </div>

          {/* Info */}
          <div className="lg:col-span-2 flex flex-col justify-end">
            <span className="badge bg-yume-500/15 text-yume-300 border border-yume-400/20 self-start">
              {worldName}
            </span>
            <h1 className="font-display text-4xl md:text-5xl font-bold text-white mt-3">
              {character.name}
            </h1>
            <div className="mt-4 flex flex-wrap gap-4 text-sm text-graphite-400">
              <span className="flex items-center gap-1.5">
                <Package size={14} />
                {charPacks.length} {t.character.packsCount}
              </span>
              <span className="flex items-center gap-1.5">
                <Images size={14} />
                {imagesAcrossPacks} {t.character.imagesTotal}
              </span>
            </div>
          </div>
        </div>

        {/* Packs section */}
        <div className="reveal mb-4">
          <h2 className="section-title">{t.character.packs}</h2>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5 mb-12">
          {charPacks.map((pack, i) => (
            <div
              key={pack.id}
              className="reveal"
              style={{ transitionDelay: `${(i % 3) * 80}ms` }}
            >
              <PackCard
                pack={pack}
                characterName={character.name}
                onOpen={() => navigate('pack-detail', { id: pack.id })}
              />
            </div>
          ))}
        </div>

        {/* Full Collections section — one card per collection */}
        {fullCollections.length > 0 && (
          <div className="reveal mb-4">
            <h2 className="section-title">{t.character.fullCollection}</h2>
          </div>
        )}
        <div className="grid sm:grid-cols-2 gap-5 mb-12">
          {fullCollections.map((collection) => {
            const discount = calculateCollectionDiscount(collection, packs);
            const totalImages = totalImagesInCollection(collection, packs);
            return (
              <div key={collection.id} className="reveal card p-6 border-yume-400/20 flex flex-col">
                <div className="flex items-center gap-2 mb-3">
                  <Sparkles size={18} className="text-yume-400" />
                  <span className="text-xs font-semibold tracking-wider text-yume-300 uppercase">
                    {t.character.fullCollection}
                  </span>
                </div>
                <h3 className="font-display text-2xl font-bold text-white">
                  {t.collectionNames[collection.nameKey as keyof typeof t.collectionNames] ??
                    collection.nameKey}
                </h3>
                <div className="mt-3 flex flex-wrap gap-4 text-sm text-graphite-400">
                  <span className="flex items-center gap-1.5">
                    <Images size={14} />
                    {totalImages} {t.character.images}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Package size={14} />
                    {collection.packIds.length} {t.character.packsCount}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Sparkles size={14} />
                    {collection.quality}
                  </span>
                </div>

                <div className="mt-5 flex items-center gap-4">
                  <div>
                    <p className="text-xs text-graphite-500">
                      {t.character.totalIfSeparate}
                    </p>
                    <p className="text-lg text-graphite-500 line-through">
                      {discount.total} ₽
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-graphite-500">
                      {t.character.collectionPrice}
                    </p>
                    <p className="text-3xl font-bold text-yume-300">
                      {discount.price} ₽
                    </p>
                  </div>
                  {discount.discount > 0 && (
                    <span className="badge bg-green-500/15 text-green-400 border border-green-500/20">
                      -{discount.discount}%
                    </span>
                  )}
                </div>

                <div className="mt-auto pt-5 flex flex-col gap-3">
                  <button
                    onClick={() => setCheckoutCollectionId(collection.id)}
                    className="btn-primary"
                  >
                    <ShoppingBag size={16} />
                    {t.character.getFullCollection}
                  </button>
                  <p className="text-xs text-graphite-500 flex items-center gap-1.5">
                    <Check size={12} className="text-green-400" />
                    {t.packDetail.demoOnly}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Demo checkout dialog — scoped to the selected collection */}
      {checkoutCollection && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto overscroll-contain bg-graphite-950/70 p-4 backdrop-blur-sm animate-fade-in"
          onClick={() => setCheckoutCollectionId(null)}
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
                onClick={() => setCheckoutCollectionId(null)}
                className="p-1.5 rounded-lg text-graphite-400 hover:text-white transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex items-center gap-3 p-3 rounded-xl bg-graphite-800/60 mb-4">
              <div className="w-14 h-14 rounded-lg overflow-hidden border border-white/10 shrink-0">
                <SmartImage
                  src={character.cover}
                  alt={character.name}
                  fallbackLabel={character.name}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="min-w-0">
                <p className="text-sm text-white font-medium truncate">
                  {t.collectionNames[
                    checkoutCollection.nameKey as keyof typeof t.collectionNames
                  ] ?? checkoutCollection.nameKey}
                </p>
                <p className="text-xs text-graphite-400">
                  {totalImagesInCollection(checkoutCollection, packs)} {t.character.images} &bull;{' '}
                  {checkoutCollection.quality}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between mb-4">
              <span className="text-graphite-400 text-sm">{t.packDetail.total}</span>
              <span className="text-xl font-bold text-yume-300">
                {checkoutCollection.price} ₽
              </span>
            </div>

            <button className="btn-primary w-full" disabled>
              <ShoppingBag size={16} />
              {t.packDetail.pay.replace('{price}', String(checkoutCollection.price))}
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
