import { useEffect, useState, useRef } from 'react';
import type { ArtFilterCategory, ArtCategory } from '@/data/content';
import { useRouter } from '@/router/Router';
import { useLang } from '@/context/LanguageContext';
import { useCatalog } from '@/context/CatalogContext';
import { useAdultMode } from '@/context/AdultModeContext';
import ArtworkCard from '@/components/ArtworkCard';
import GeneratedArtCard from '@/components/GeneratedArtCard';
import type { GeneratedArt } from '@/data/generations';
import { fetchPublicGallery } from '@/services/userFiles';

/** «Latest» — лента свежих загрузок, а не отдельная категория в БД. */
const LATEST_LIMIT = 60;

export default function AnimeArt() {
  const { navigate } = useRouter();
  const { t } = useLang();
  // Арты из БД: всё, что загружено в админке, видно здесь без пересборки.
  const { artworks, loading } = useCatalog();
  const { adult } = useAdultMode();
  // Превью 18+ паков не участвуют в ленте без подтверждённого возраста.
  const visibleArtworks = artworks.filter((a) => !a.isAdult || adult);
  const [filter, setFilter] = useState<ArtFilterCategory>('All');
  const [community, setCommunity] = useState<readonly GeneratedArt[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Работы пользователей из Студии: только прошедшие ручную модерацию.
  useEffect(() => {
    let alive = true;
    fetchPublicGallery(adult)
      .then((items) => {
        if (!alive) return;
        setCommunity(
          items.map((item) => ({
            id: `gallery-${item.id}`,
            prompt: item.prompt,
            modelId: item.modelLabel || 'AI',
            rating: item.isAdult ? 'adult' : 'sfw',
            kind: item.kind,
            imageUrl: item.url,
            chargedY: 0,
            createdAt: item.createdAt,
            fromGallery: true,
          })),
        );
      })
      .catch(() => {
        /* галерея сообщества недоступна — каталог работает как раньше */
      });
    return () => {
      alive = false;
    };
  }, [adult]);

  const showCommunity = community.length > 0 && (filter === 'All' || filter === 'Latest');

  const filterLabels: Record<ArtFilterCategory, string> = {
    All: t.animeart.filters.all,
    Latest: t.animeart.filters.latest,
    Characters: t.animeart.filters.characters,
    'Pack Preview': t.animeart.filters.packPreview,
    Wallpapers: t.animeart.filters.wallpapers,
    Original: t.animeart.filters.original,
  };

  const filters: ArtFilterCategory[] = [
    'All',
    'Latest',
    'Characters',
    'Pack Preview',
    'Wallpapers',
    'Original',
  ];

  // Пустые категории не показываем: фильтр, за которым ничего нет, только путает.
  const availableFilters = filters.filter((f) => {
    if (f === 'All' || f === 'Latest') return visibleArtworks.length > 0;
    return visibleArtworks.some((a) => a.category === f);
  });

  const filtered =
    filter === 'All'
      ? visibleArtworks
      : filter === 'Latest'
      ? visibleArtworks.slice(0, LATEST_LIMIT)
      : visibleArtworks.filter((a) => a.category === (filter as ArtCategory));

  return (
    <div className="relative z-10 px-3 sm:px-5 lg:px-7 pt-24 pb-12">
      <div className="max-w-8xl mx-auto">
        {/* Compact header — filter chips double as the page title context */}
        <div
          ref={scrollRef}
          className="reveal scroll-rail flex gap-2 mb-6 pb-2 -mx-3 px-3 sm:mx-0 sm:px-0 sm:flex-wrap"
        >
          {(availableFilters.length > 1 ? availableFilters : filters).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`px-4 py-2 rounded-full text-sm font-medium whitespace-nowrap transition-all duration-200 shrink-0 ${
                filter === f
                  ? 'bg-white text-graphite-950'
                  : 'border border-white/10 text-graphite-300 hover:text-white hover:border-white/25'
              }`}
            >
              {filterLabels[f]}
            </button>
          ))}
        </div>

        {showCommunity && (
          <section className="mb-8">
            <div className="mb-4 flex items-end justify-between gap-3">
              <div>
                <h2 className="section-title">{t.feed.communityTitle}</h2>
                <p className="mt-1 text-sm text-graphite-400">{t.feed.communitySub}</p>
              </div>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-3">
              {community.map((art) => (
                <GeneratedArtCard key={art.id} art={art} />
              ))}
            </div>
          </section>
        )}

        {/* Pinterest masonry feed */}
        <div className="columns-2 md:columns-3 lg:columns-4 xl:columns-5 [column-fill:_balance] gap-3 sm:gap-4">
          {filtered.map((art) => (
            <div key={art.id} className="break-inside-avoid mb-3 sm:mb-4">
              <ArtworkCard
                artwork={art}
                onClick={() => navigate('artwork-detail', { id: art.id })}
              />
            </div>
          ))}
        </div>

        {!loading && filtered.length === 0 && (
          <p className="text-center text-graphite-400 py-20">
            {t.animeart.empty}
          </p>
        )}
      </div>
    </div>
  );
}
