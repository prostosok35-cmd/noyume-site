import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import supabase from '@/utils/supabase';
import { mediaUrl } from '@/utils/media';
import {
  worlds as staticWorlds,
  type World,
  type Character,
  type Pack,
  type FullCollection,
  type Artwork,
  type ProductAttribute,
} from '@/data/content';

/**
 * Живой каталог витрины. Всё, что владелец загружает в админке (миры,
 * персонажи, арты, паки, коллекции), читается здесь из Supabase и попадает
 * на сайт без пересборки.
 *
 * - RLS отдаёт анониму только активные строки активной цепочки
 *   world → character → product/image, поэтому фильтры `is_active` не нужны.
 * - PostgREST режет ответ на MAX_ROWS (обычно 1000), поэтому таблицы читаются
 *   страницами по 1000 строк с устойчивой сортировкой по ключу.
 * - Пустая БД (ещё ничего не добавили) оставляет статический список миров,
 *   чтобы витрина не отваливалась в пустоту.
 */

const PAGE_SIZE = 1000;

/** Сколько ждём первую загрузку каталога, прежде чем показать «нет связи». */
const LOAD_TIMEOUT_MS = 15_000;

/** Причина сбоя — от неё зависит подсказка на экране «нет связи». */
export type ConnectionErrorKind = 'offline' | 'timeout' | 'network';

/** Событие «каталог изменился» — админка шлёт его после каждой записи. */
export const CATALOG_CHANGED_EVENT = 'noyume:catalog-changed';

type CatalogTable =
  | 'worlds'
  | 'characters'
  | 'images'
  | 'products'
  | 'product_images'
  | 'product_previews'
  | 'product_includes';

async function fetchAllRows<T>(
  table: CatalogTable,
  columns: string,
  orderBy: string[],
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    let query = supabase.from(table).select(columns);
    for (const column of orderBy) query = query.order(column, { ascending: true });
    const { data, error } = await query.range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    const page = (data ?? []) as unknown as T[];
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return rows;
}

interface DbWorld {
  id: string;
  slug: string;
  name: string;
  cover_url: string | null;
  sort_order: number;
}

interface DbCharacter {
  id: string;
  world_id: string;
  slug: string;
  name: string;
  cover_url: string | null;
  sort_order: number;
}

interface DbImage {
  id: string;
  character_id: string;
  stock_url: string | null;
  full_url: string | null;
  sort_order: number;
  created_at: string;
}

interface DbProduct {
  id: string;
  character_id: string;
  name: string;
  description: string | null;
  cover_url: string | null;
  price: number | string;
  delivery_quality: string;
  is_collection: boolean;
  is_adult: boolean;
  attributes: ProductAttribute[] | null;
  sort_order: number;
  created_at: string;
}

interface DbImageLink {
  product_id: string;
  image_id: string;
  sort_order: number;
}

interface DbIncludeLink {
  parent_product_id: string;
  included_product_id: string;
  sort_order: number;
}

interface CatalogSnapshot {
  worlds: World[];
  characters: Character[];
  artworks: Artwork[];
  packs: Pack[];
  collections: FullCollection[];
}

interface CatalogData extends CatalogSnapshot {
  /** true, пока идёт первый запрос к БД. */
  loading: boolean;
  /** Сообщение об ошибке сети БД (витрина при этом остаётся на статике). */
  error: string | null;
  /** Тип сбоя: офлайн, таймаут или ответ сервера с ошибкой. */
  errorKind: ConnectionErrorKind | null;
  /** Принудительно перечитать каталог (например, после правки в админке). */
  reload: () => void;
}

const EMPTY: CatalogSnapshot = {
  worlds: staticWorlds,
  characters: [],
  artworks: [],
  packs: [],
  collections: [],
};

const CatalogContext = createContext<CatalogData>({
  ...EMPTY,
  loading: true,
  error: null,
  errorKind: null,
  reload: () => {},
});

/** Число из numeric-колонки PostgREST приходит строкой. */
function toPrice(value: number | string): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

/** Арт-превью для сеток: сначала облегчённый сток, потом 4K. */
function thumbSrc(image: DbImage): string {
  return mediaUrl(image.stock_url || image.full_url || '');
}

/** Файл для скачивания: сначала 4K, потом сток. */
function fileSrc(image: DbImage): string {
  return mediaUrl(image.full_url || image.stock_url || '');
}

function groupBy<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const k = key(row);
    const list = map.get(k);
    if (list) list.push(row);
    else map.set(k, [row]);
  }
  return map;
}

async function loadCatalog(): Promise<CatalogSnapshot> {
  const [dbWorlds, dbChars, dbImages, dbProducts, imageLinks, previewLinks, includeLinks] =
    await Promise.all([
      fetchAllRows<DbWorld>('worlds', 'id, slug, name, cover_url, sort_order', [
        'sort_order',
        'id',
      ]),
      fetchAllRows<DbCharacter>('characters', 'id, world_id, slug, name, cover_url, sort_order', [
        'sort_order',
        'id',
      ]),
      fetchAllRows<DbImage>(
        'images',
        'id, character_id, stock_url, full_url, sort_order, created_at',
        ['character_id', 'sort_order', 'id'],
      ),
      fetchAllRows<DbProduct>(
        'products',
        'id, character_id, name, description, cover_url, price, delivery_quality, is_collection, is_adult, attributes, sort_order, created_at',
        ['character_id', 'sort_order', 'id'],
      ),
      // Порядок ссылок задаёт админка (sort_order), поэтому читаем его же.
      fetchAllRows<DbImageLink>('product_images', 'product_id, image_id, sort_order', [
        'product_id',
        'sort_order',
        'image_id',
      ]),
      fetchAllRows<DbImageLink>('product_previews', 'product_id, image_id, sort_order', [
        'product_id',
        'sort_order',
        'image_id',
      ]),
      fetchAllRows<DbIncludeLink>(
        'product_includes',
        'parent_product_id, included_product_id, sort_order',
        ['parent_product_id', 'sort_order', 'included_product_id'],
      ),
    ]);

  // БД пуста — остаёмся на статических мирах.
  if (dbWorlds.length === 0) return EMPTY;

  const worldById = new Map(dbWorlds.map((w) => [w.id, w]));
  const imageById = new Map(dbImages.map((i) => [i.id, i]));

  const imagesByCharacter = groupBy(dbImages, (i) => i.character_id);
  const productsByCharacter = groupBy(dbProducts, (p) => p.character_id);

  const deliveryImageIds = new Map<string, string[]>();
  for (const link of imageLinks) {
    const list = deliveryImageIds.get(link.product_id);
    if (list) list.push(link.image_id);
    else deliveryImageIds.set(link.product_id, [link.image_id]);
  }

  const previewImageIds = new Map<string, string[]>();
  const previewProductByImage = new Map<string, string>();
  for (const link of previewLinks) {
    const list = previewImageIds.get(link.product_id);
    if (list) list.push(link.image_id);
    else previewImageIds.set(link.product_id, [link.image_id]);
    if (!previewProductByImage.has(link.image_id)) {
      previewProductByImage.set(link.image_id, link.product_id);
    }
  }

  const includedProductIds = new Map<string, string[]>();
  for (const link of includeLinks) {
    const list = includedProductIds.get(link.parent_product_id);
    if (list) list.push(link.included_product_id);
    else includedProductIds.set(link.parent_product_id, [link.included_product_id]);
  }

  const characters: Character[] = [];
  const packs: Pack[] = [];
  const collections: FullCollection[] = [];

  const sortedChars = [...dbChars].sort(
    (a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name),
  );

  for (const c of sortedChars) {
    const world = worldById.get(c.world_id);
    if (!world) continue;

    const charImages = imagesByCharacter.get(c.id) ?? [];
    const products = [...(productsByCharacter.get(c.id) ?? [])].sort(
      (a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name),
    );
    const regular = products.filter((p) => !p.is_collection);
    const collectionProducts = products.filter((p) => p.is_collection);

    const charPacks: Pack[] = regular.map((p, index) => {
      const previewIds = previewImageIds.get(p.id) ?? [];
      const deliveryIds = deliveryImageIds.get(p.id) ?? [];
      const previewUrls = previewIds
        .map((id) => imageById.get(id))
        .filter((img): img is DbImage => Boolean(img))
        .map(fileSrc);
      const deliveryUrls = deliveryIds
        .map((id) => imageById.get(id))
        .filter((img): img is DbImage => Boolean(img))
        .map(thumbSrc);

      return {
        id: p.id,
        characterId: c.slug,
        worldId: world.slug as World['id'],
        number: index + 1,
        // Stock — премиальный тир (выше 4K), поэтому у него три звезды.
        rarity: p.delivery_quality === 'stock' ? 3 : 2,
        quality: p.delivery_quality === '4k' ? '4k' : 'stock',
        imageCount: deliveryIds.length,
        previewCount: previewIds.length,
        price: toPrice(p.price),
        cover: mediaUrl(p.cover_url) || previewUrls[0] || deliveryUrls[0] || '',
        description: p.description ?? '',
        gallery: previewUrls,
        isAdult: Boolean(p.is_adult),
        attributes: Array.isArray(p.attributes) ? p.attributes : [],
      };
    });

    const charCollections: FullCollection[] = collectionProducts.map((p) => ({
      id: p.id,
      characterId: c.slug,
      worldId: world.slug as World['id'],
      nameKey: p.name,
      packIds: includedProductIds.get(p.id) ?? [],
      price: toPrice(p.price),
      quality: p.delivery_quality === '4k' ? '4K' : 'Stock',
      attributes: Array.isArray(p.attributes) ? p.attributes : [],
    }));

    const charCover =
      mediaUrl(c.cover_url) || (charImages[0] ? thumbSrc(charImages[0]) : '');

    characters.push({
      id: c.slug,
      name: c.name,
      worldId: world.slug as World['id'],
      cover: charCover,
      packIds: charPacks.map((p) => p.id),
      collectionIds: charCollections.map((fc) => fc.id),
    });

    packs.push(...charPacks);
    collections.push(...charCollections);
  }

  const productById = new Map(dbProducts.map((p) => [p.id, p]));
  const artworks: Artwork[] = [];
  for (const c of sortedChars) {
    const charImages = imagesByCharacter.get(c.id) ?? [];
    charImages.forEach((img, index) => {
      const previewProductId = previewProductByImage.get(img.id);
      artworks.push({
        id: img.id,
        title: `${c.name} · Art ${index + 1}`,
        character: c.name,
        category: previewProductId ? 'Pack Preview' : 'Characters',
        image: thumbSrc(img),
        aspect: 'portrait',
        packId: previewProductId,
        isPreview: Boolean(previewProductId),
        isAdult: Boolean(previewProductId && productById.get(previewProductId)?.is_adult),
        createdAt: img.created_at,
      });
    });
  }
  // Свежие загрузки — сверху: их показывает и «Latest», и главная.
  artworks.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));

  const worlds: World[] = [...dbWorlds]
    .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name))
    .map((w) => ({
      id: w.slug as World['id'],
      nameKey: w.name,
      cover:
        mediaUrl(w.cover_url) ||
        characters.find((c) => c.worldId === w.slug && c.cover)?.cover ||
        '',
      hasContent: characters.some((c) => c.worldId === w.slug),
    }));

  return { worlds, characters, artworks, packs, collections };
}

export function CatalogProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<CatalogSnapshot>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorKind, setErrorKind] = useState<ConnectionErrorKind | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);

    const fail = (kind: ConnectionErrorKind, message: string) => {
      if (!alive) return;
      setError(message);
      setErrorKind(kind);
      setLoading(false);
    };

    // Телефон уже знает, что сети нет, — не заставляем ждать таймаут.
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      fail('offline', 'нет интернета');
      return () => {
        alive = false;
      };
    }

    // Слабая сеть и VPN умеют держать запрос без ответа минутами: через
    // 15 секунд показываем «нет связи» с кнопкой «Повторить». Поздний
    // успешный ответ всё равно подхватится и сам уберёт этот экран.
    const timer = window.setTimeout(() => {
      fail('timeout', 'сервер не ответил вовремя');
    }, LOAD_TIMEOUT_MS);

    loadCatalog()
      .then((next) => {
        if (!alive) return;
        setSnapshot(next);
        setError(null);
        setErrorKind(null);
      })
      .catch((e) => {
        if (!alive) return;
        setError(e instanceof Error ? e.message : 'Ошибка загрузки каталога');
        setErrorKind('network');
      })
      .finally(() => {
        if (!alive) return;
        window.clearTimeout(timer);
        setLoading(false);
      });

    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [version]);

  // Правка в админке (в этой вкладке) обновляет витрину без перезагрузки;
  // возврат в вкладку подтягивает изменения, сделанные в соседней.
  useEffect(() => {
    let timer: number | undefined;
    const refresh = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setVersion((v) => v + 1), 400);
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    window.addEventListener(CATALOG_CHANGED_EVENT, refresh);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(CATALOG_CHANGED_EVENT, refresh);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  const reload = useCallback(() => setVersion((v) => v + 1), []);

  const value = useMemo<CatalogData>(
    () => ({ ...snapshot, loading, error, errorKind, reload }),
    [snapshot, loading, error, errorKind, reload],
  );

  return <CatalogContext.Provider value={value}>{children}</CatalogContext.Provider>;
}

export function useCatalog(): CatalogData {
  return useContext(CatalogContext);
}
