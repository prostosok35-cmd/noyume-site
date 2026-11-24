import { Children, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Check, Download, Loader2, Package, Search, Sparkles, X } from 'lucide-react';
import type { Artwork, Pack } from '@/data/content';
import { useRouter } from '@/router/Router';
import { useLang } from '@/context/LanguageContext';
import { useCatalog } from '@/context/CatalogContext';
import { useAdultMode } from '@/context/AdultModeContext';
import ArtworkCard from '@/components/ArtworkCard';
import GeneratedArtCard from '@/components/GeneratedArtCard';
import SmartImage from '@/components/SmartImage';
import {
  getGenerations,
  setGenerationFileId,
  subscribeGenerations,
  type GeneratedArt,
} from '@/data/generations';
import { fetchPublicGallery, type PublicGalleryItem } from '@/services/userFiles';
import { buildFilename, downloadImage } from '@/utils/download';

/** Категории галереи: общая лента, AI-работы, паки и арты персонажей. */
type FeedFilter = 'All' | 'AI' | 'Packs' | 'Characters';

/** Больше работ лента не тянет: страница должна оставаться быстрой. */
const FEED_LIMIT = 60;

/** Старые записи не хранили id файла: связываем их с галереей по промпту и времени. */
const GALLERY_LINK_WINDOW_MS = 15 * 60 * 1000;

function linkLegacyGallery(items: readonly PublicGalleryItem[]): void {
  const claimed = new Set<string>();
  for (const item of items) {
    const galleryTime = Date.parse(item.createdAt);
    if (Number.isNaN(galleryTime)) continue;
    let best: GeneratedArt | null = null;
    let bestDelta = Number.POSITIVE_INFINITY;
    for (const art of getGenerations()) {
      if (art.fileId || art.kind !== item.kind || claimed.has(art.id)) continue;
      if (art.prompt.trim() !== item.prompt.trim()) continue;
      const localTime = Date.parse(art.createdAt);
      if (Number.isNaN(localTime)) continue;
      const delta = Math.abs(localTime - galleryTime);
      if (delta <= GALLERY_LINK_WINDOW_MS && delta < bestDelta) {
        best = art;
        bestDelta = delta;
      }
    }
    if (best) {
      claimed.add(best.id);
      setGenerationFileId(best.id, item.id);
    }
  }
}

type FeedItem =
  | { key: string; kind: 'ai'; art: GeneratedArt }
  | { key: string; kind: 'catalog'; work: Artwork }
  | { key: string; kind: 'pack'; pack: Pack };

type PackFeedItem = Extract<FeedItem, { kind: 'pack' }>;

/** Чаще, чем раз в пять карточек, пак в ленте показывать не стоит. */
const PACK_EVERY_MAX = 5;

/**
 * Смешивает работы и паки так, чтобы паки шли равномерно по ленте, а не
 * сваливались в конец. Паки идут по кругу: один и тот же пак снова попадается
 * дальше по ленте, как реклама, а не только в день добавления.
 */
function buildMixedFeed(artStream: FeedItem[], packStream: PackFeedItem[]): FeedItem[] {
  if (packStream.length === 0) return artStream;
  if (artStream.length === 0) return packStream;

  // На короткой ленте шаг меньше, иначе паки в неё просто не попадут.
  const step = Math.max(2, Math.min(PACK_EVERY_MAX, Math.ceil(artStream.length / 3)));

  const out: FeedItem[] = [];
  let packCursor = 0;
  artStream.forEach((item, index) => {
    out.push(item);
    if ((index + 1) % step !== 0) return;
    const pack = packStream[packCursor % packStream.length];
    packCursor += 1;
    // Ключ с номером круга: одна и та же карточка повторяется в ленте.
    out.push({ ...pack, key: `${pack.key}-round-${packCursor}` });
  });
  return out;
}

/**
 * Две карточки в ряд. Правая колонка сдвинута вниз, поэтому карточки идут
 * ступенями, а не ровными рядами «по линейке».
 */
function StaggeredFeed({ children }: { children: ReactNode }) {
  const items = Children.toArray(children);
  return (
    <div className="mx-auto grid max-w-5xl grid-cols-2 items-start gap-3 sm:gap-4">
      <div className="flex min-w-0 flex-col gap-3 sm:gap-4">
        {items.filter((_, index) => index % 2 === 0)}
      </div>
      <div className="mt-8 flex min-w-0 flex-col gap-3 sm:mt-16 sm:gap-4">
        {items.filter((_, index) => index % 2 === 1)}
      </div>
    </div>
  );
}

interface PackGalleryCardProps {
  pack: Pack;
  label: string;
  characterName: string;
  onOpen: () => void;
}

/** Карточка пака в галерее: обложка + миниатюры превью, любая ведёт в пак. */
function PackGalleryCard({ pack, label, characterName, onOpen }: PackGalleryCardProps) {
  const { t } = useLang();
  const previews = useMemo(() => pack.gallery.filter(Boolean), [pack.gallery]);
  // В карточке показываем три миниатюры, скачивать можно все превью пака.
  const shown = previews.slice(0, 3);
  const [states, setStates] = useState<Record<number, 'saving' | 'done' | 'failed'>>({});
  const [bulk, setBulk] = useState<'idle' | 'saving' | 'done'>('idle');
  const fileBase = `${characterName || 'noyume'}-${pack.id}-preview`;

  const saveOne = useCallback(
    async (index: number) => {
      const url = previews[index];
      if (!url) return;
      setStates((prev) => ({ ...prev, [index]: 'saving' }));
      const result = await downloadImage(url, buildFilename(fileBase, index, url));
      setStates((prev) => ({ ...prev, [index]: result === 'failed' ? 'failed' : 'done' }));
    },
    [previews, fileBase],
  );

  const saveAll = useCallback(async () => {
    if (bulk === 'saving' || previews.length === 0) return;
    setBulk('saving');
    for (let i = 0; i < previews.length; i += 1) await saveOne(i);
    setBulk('done');
    window.setTimeout(() => setBulk('idle'), 2400);
  }, [bulk, previews.length, saveOne]);

  return (
    <article className="group overflow-hidden rounded-2xl border border-white/10 bg-graphite-900/60 transition-colors hover:border-yume-400/30">
      <button
        onClick={onOpen}
        className="relative block w-full overflow-hidden bg-graphite-950/50 text-left"
        aria-label={`${label} — ${t.animeart.packOpen}`}
      >
        <SmartImage
          src={pack.cover}
          alt={label}
          fallbackLabel={label}
          className="block h-auto min-h-[160px] max-h-[80vh] w-full object-contain"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-graphite-950/90 via-graphite-950/10 to-transparent" />
        <span className="absolute left-2.5 top-2.5 rounded-md border border-white/10 bg-graphite-950/75 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-graphite-300 backdrop-blur-sm">
          {t.animeart.filters.packs}
        </span>
        <span className="absolute right-2.5 top-2.5 rounded-md bg-yume-500/90 px-1.5 py-0.5 text-[11px] font-bold text-yume-950">
          {pack.price} ₽
        </span>
      </button>

      <div className="p-3">
        <button onClick={onOpen} className="block w-full text-left">
          <p className="truncate text-sm font-semibold text-white transition-colors group-hover:text-yume-300">
            {label}
          </p>
          <p className="mt-0.5 truncate text-[11px] text-graphite-400">{characterName}</p>
        </button>

        {shown.length > 0 && (
          <div className="mt-2 grid grid-cols-3 gap-1.5">
            {shown.map((src, index) => (
              <div
                key={`${src}-${index}`}
                className="relative aspect-square overflow-hidden rounded-md border border-white/10"
              >
                <button
                  onClick={onOpen}
                  aria-label={`${label} — ${t.artwork.preview} ${index + 1}`}
                  className="absolute inset-0"
                >
                  <SmartImage
                    src={src}
                    alt=""
                    fallbackLabel=""
                    className="h-full w-full object-cover"
                  />
                </button>
                <button
                  onClick={() => void saveOne(index)}
                  aria-label={`${t.packs.downloadPreview} ${index + 1}`}
                  className="absolute bottom-1 right-1 z-10 rounded-md border border-white/15 bg-graphite-950/80 p-1.5 text-white backdrop-blur-sm transition-colors hover:border-yume-400/60 hover:text-yume-300"
                >
                  {states[index] === 'saving' ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : states[index] === 'done' ? (
                    <Check size={13} className="text-green-400" />
                  ) : (
                    <Download size={13} />
                  )}
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] text-graphite-500">
            {pack.imageCount} {t.packs.images}
          </span>
          <div className="flex items-center gap-2">
            {previews.length > 0 && (
              <button
                onClick={() => void saveAll()}
                className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2 py-1 text-[11px] font-medium text-graphite-300 transition-colors hover:border-yume-400/40 hover:text-white"
              >
                {bulk === 'saving' ? (
                  <Loader2 size={11} className="animate-spin" />
                ) : bulk === 'done' ? (
                  <Check size={11} className="text-green-400" />
                ) : (
                  <Download size={11} />
                )}
                {bulk === 'saving'
                  ? t.packs.downloading
                  : bulk === 'done'
                  ? t.packs.downloaded
                  : t.packs.downloadAllFree}
              </button>
            )}
            <button
              onClick={onOpen}
              className="text-[11px] font-semibold text-yume-300 transition-colors hover:text-yume-200"
            >
              {t.animeart.packOpen}
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}

export default function AnimeArt() {
  const { navigate } = useRouter();
  const { t } = useLang();
  // Арты из БД: всё, что загружено в админке, видно здесь без пересборки.
  const { artworks, packs, characters, loading } = useCatalog();
  const { adult } = useAdultMode();
  const [filter, setFilter] = useState<FeedFilter>('All');
  const [query, setQuery] = useState('');
  const [generations, setGenerations] = useState<readonly GeneratedArt[]>([]);
  const [community, setCommunity] = useState<readonly GeneratedArt[]>([]);

  useEffect(() => subscribeGenerations(setGenerations), []);

  // Работы пользователей из Студии: только прошедшие ручную модерацию.
  useEffect(() => {
    let alive = true;
    fetchPublicGallery(adult)
      .then((items) => {
        if (!alive) return;
        // Сначала склеиваем старые локальные записи с их файлами в галерее,
        // иначе одна и та же работа видна дважды: с меткой и без неё.
        linkLegacyGallery(items);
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
            fileId: item.id,
            fromGallery: true,
          })),
        );
      })
      .catch(() => {
        /* галерея сообщества недоступна — локальные работы и каталог работают */
      });
    return () => {
      alive = false;
    };
  }, [adult]);

  // Свои генерации + одобренные модерацией: свежие сверху, без дублей.
  const aiFeed = useMemo(() => {
    const galleryFileIds = new Set(
      community.map((item) => item.fileId).filter((id): id is string => Boolean(id)),
    );
    const seen = new Set<string>();
    return [...community, ...generations]
      .filter((item) => {
        // Одобренная работа уже есть в галерее — локальную копию не дублируем.
        if (!item.fromGallery && item.fileId && galleryFileIds.has(item.fileId)) return false;
        if (!adult && item.rating === 'adult') return false;
        if (seen.has(item.imageUrl)) return false;
        seen.add(item.imageUrl);
        return true;
      })
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
      .slice(0, FEED_LIMIT);
  }, [community, generations, adult]);

  const visibleArtworks = useMemo(
    () => artworks.filter((a) => !a.isAdult || adult),
    [artworks, adult],
  );
  const adultPacks = useMemo(
    () => packs.filter((p) => !p.isAdult || adult),
    [packs, adult],
  );

  const characterNameOf = (pack: Pack) =>
    characters.find((c) => c.id === pack.characterId)?.name ?? '';
  const packLabelOf = (pack: Pack) => {
    const name = characterNameOf(pack);
    return `${name || t.packs.title} #${String(pack.number).padStart(2, '0')}`;
  };

  // Поиск по промпту/модели, названию пака и персонажу — как в галереях.
  const q = query.trim().toLowerCase();
  const match = (text: string | undefined) => !q || (text ?? '').toLowerCase().includes(q);

  const filteredAi = aiFeed.filter((art) => match(art.prompt) || match(art.modelId));
  const filteredPacks = adultPacks.filter(
    (pack) =>
      match(packLabelOf(pack)) ||
      match(characterNameOf(pack)) ||
      match(pack.description),
  );
  const characterArtworks = visibleArtworks.filter((a) => a.category === 'Characters');
  const filteredCharacters = characterArtworks.filter(
    (art) => match(art.title) || match(art.character),
  );

  const counts: Record<FeedFilter, number> = {
    All: filteredAi.length + filteredPacks.length + filteredCharacters.length,
    AI: filteredAi.length,
    Packs: filteredPacks.length,
    Characters: filteredCharacters.length,
  };

  // Общая лента: работы (AI + арты персонажей) по дате, паки вставлены равномерно.
  const artEntries: Array<{ item: FeedItem; createdAt: string }> = [
    ...filteredAi.map((art): { item: FeedItem; createdAt: string } => ({
      item: { key: `ai-${art.id}`, kind: 'ai', art },
      createdAt: art.createdAt,
    })),
    ...filteredCharacters.map((work): { item: FeedItem; createdAt: string } => ({
      item: { key: `art-${work.id}`, kind: 'catalog', work },
      createdAt: work.createdAt ?? '',
    })),
  ].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));

  const mixedItems =
    filter === 'All'
      ? buildMixedFeed(
          artEntries.map((entry) => entry.item),
          filteredPacks.map<PackFeedItem>((pack) => ({ key: `pack-${pack.id}`, kind: 'pack', pack })),
        )
      : [];

  const filterLabels: Record<FeedFilter, string> = {
    All: t.animeart.filters.all,
    AI: t.animeart.filters.ai,
    Packs: t.animeart.filters.packs,
    Characters: t.animeart.filters.characters,
  };

  const filters: FeedFilter[] = ['All', 'AI', 'Packs', 'Characters'];

  const renderItem = (item: FeedItem) => {
    if (item.kind === 'ai') return <GeneratedArtCard art={item.art} />;
    if (item.kind === 'catalog') {
      return (
        <ArtworkCard
          artwork={item.work}
          fullImage
          onClick={() => navigate('artwork-detail', { id: item.work.id })}
        />
      );
    }
    return (
      <PackGalleryCard
        pack={item.pack}
        label={packLabelOf(item.pack)}
        characterName={characterNameOf(item.pack)}
        onOpen={() => navigate('pack-detail', { id: item.pack.id })}
      />
    );
  };

  const emptyText = q
    ? t.animeart.nothingFound
    : filter === 'Packs'
    ? t.animeart.emptyPacks
    : filter === 'Characters'
    ? t.animeart.empty
    : t.animeart.emptyFeed;

  const emptyBlock = (
    <div className="rounded-2xl border border-dashed border-white/15 p-10 text-center">
      <p className="text-graphite-400">{emptyText}</p>
      {!q && (filter === 'All' || filter === 'AI') && (
        <button onClick={() => navigate('generate')} className="btn-primary mt-4">
          <Sparkles size={16} />
          {t.animeart.generateCta}
        </button>
      )}
    </div>
  );

  return (
    <div className="relative z-10 px-3 sm:px-5 lg:px-7 pt-24 pb-12">
      <div className="max-w-8xl mx-auto">
        {/* Заголовок + два выхода: сгенерировать свою или посмотреть паки */}
        <div className="reveal mb-6">
          <h1 className="font-display text-3xl md:text-4xl font-bold text-white">
            {t.animeart.title}
          </h1>
          <p className="mt-2 max-w-2xl text-graphite-400">{t.animeart.desc}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button onClick={() => navigate('generate')} className="btn-primary">
              <Sparkles size={16} />
              {t.animeart.generateCta}
            </button>
            <button onClick={() => navigate('packs')} className="btn-outline">
              <Package size={16} />
              {t.animeart.packsCta}
            </button>
          </div>
        </div>

        {/* Категории со счётчиками + поиск по всей галерее */}
        <div className="reveal mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="scroll-rail -mx-3 flex gap-2 px-3 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
            {filters.map((f) => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-4 py-2 text-sm font-medium transition-all duration-200 ${
                  filter === f
                    ? 'bg-white text-graphite-950'
                    : 'border border-white/10 text-graphite-300 hover:border-white/25 hover:text-white'
                }`}
              >
                {filterLabels[f]}
                <span className="text-[11px] font-semibold text-graphite-500">
                  {counts[f]}
                </span>
              </button>
            ))}
          </div>

          <div className="relative block w-full shrink-0 lg:w-72">
            <Search
              size={15}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-graphite-500"
            />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t.animeart.searchPlaceholder}
              className="w-full rounded-full border border-white/10 bg-white/[0.03] py-2 pl-9 pr-9 text-sm text-white placeholder:text-graphite-500 focus:border-yume-400/40 focus:outline-none"
            />
            {query && (
              <button
                onClick={() => setQuery('')}
                aria-label={t.animeart.clearSearch}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-graphite-500 transition-colors hover:text-white"
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>

        {filter === 'All' &&
          (mixedItems.length > 0 ? (
            <StaggeredFeed>
              {mixedItems.map((item) => (
                <div key={item.key}>{renderItem(item)}</div>
              ))}
            </StaggeredFeed>
          ) : (
            emptyBlock
          ))}

        {filter === 'AI' &&
          (filteredAi.length > 0 ? (
            <StaggeredFeed>
              {filteredAi.map((art) => (
                <GeneratedArtCard key={art.id} art={art} />
              ))}
            </StaggeredFeed>
          ) : (
            emptyBlock
          ))}

        {filter === 'Packs' &&
          (filteredPacks.length > 0 ? (
            <StaggeredFeed>
              {filteredPacks.map((pack) => (
                <PackGalleryCard
                  key={pack.id}
                  pack={pack}
                  label={packLabelOf(pack)}
                  characterName={characterNameOf(pack)}
                  onOpen={() => navigate('pack-detail', { id: pack.id })}
                />
              ))}
            </StaggeredFeed>
          ) : (
            emptyBlock
          ))}

        {filter === 'Characters' &&
          (filteredCharacters.length > 0 ? (
            <StaggeredFeed>
              {filteredCharacters.map((art) => (
                <ArtworkCard
                  key={art.id}
                  artwork={art}
                  fullImage
                  onClick={() => navigate('artwork-detail', { id: art.id })}
                />
              ))}
            </StaggeredFeed>
          ) : (
            !loading && emptyBlock
          ))}
      </div>
    </div>
  );
}
