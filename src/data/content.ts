// NoYume content model: World → Character → Pack → Full Collection
//
// ЗАПОЛНЕННЫЙ каталог переехал в Supabase (админка → admin-api → таблицы
// worlds/characters/images/products). Здесь остаются:
//  - справочники, не зависящие от контента (миры, редкости, проекты, оформление);
//  - типы и lookup-хелперы — их используют страницы с graceful empty-state.
// Статических персонажей/паков/артов больше НЕТ: до подключения Supabase
// витрина честно пустая, контент добавляет владелец через админку.

export type WorldId = 'anime' | 'genshin' | 'zzz' | 'hsr' | 'wuwa';

export interface World {
  id: WorldId;
  nameKey: string; // key into t.worlds
  hasContent: boolean;
  /** Обложка мира из БД (Storage-URL); пусто —(itemId см. SmartImage fallback). */
  cover?: string;
}

export const worlds: World[] = [
  { id: 'anime', nameKey: 'anime', hasContent: false },
  { id: 'genshin', nameKey: 'genshin', hasContent: false },
  { id: 'zzz', nameKey: 'zzz', hasContent: false },
  { id: 'hsr', nameKey: 'hsr', hasContent: false },
  { id: 'wuwa', nameKey: 'wuwa', hasContent: false },
];

export type Rarity = 1 | 2 | 3;

export interface RarityInfo {
  stars: Rarity;
  nameKey: 'pulse' | 'nova' | 'eclipse';
}

export const rarityInfo: Record<Rarity, RarityInfo> = {
  1: { stars: 1, nameKey: 'pulse' },
  2: { stars: 2, nameKey: 'nova' },
  3: { stars: 3, nameKey: 'eclipse' },
};

export function rarityStars(r: Rarity): string {
  return '✦'.repeat(r);
}

export interface Character {
  id: string;
  name: string;
  worldId: WorldId;
  cover: string;
  packIds: string[];
  collectionIds: string[];
}

export interface Pack {
  id: string;
  characterId: string;
  worldId: WorldId;
  number: number; // #01, #02, etc.
  rarity: Rarity;
  // Each pack ships in exactly ONE quality tier: 'stock' or '4k'.
  // Stock packs are priced HIGHER than 4K packs (stock is the premium tier).
  quality: 'stock' | '4k';
  imageCount: number;
  // Free previews are a bonus OUTSIDE the pack — they are not part of imageCount.
  previewCount: number;
  price: number;
  cover: string;
  description: string;
  gallery: string[];
}

export interface FullCollection {
  id: string;
  characterId: string;
  worldId: WorldId;
  nameKey: string;
  packIds: string[];
  price: number;
  quality: string;
}

// Пусто до наполнения через админку (Supabase).
export const characters: Character[] = [];
export const packs: Pack[] = [];
export const fullCollections: FullCollection[] = [];

// --- Lookup helpers (безопасны на пустом каталоге) ---

export function getWorldById(id: WorldId): World | undefined {
  return worlds.find((w) => w.id === id);
}

export function getCharactersByWorld(worldId: WorldId): Character[] {
  return characters.filter((c) => c.worldId === worldId);
}

export function getCharacterById(id: string): Character | undefined {
  return characters.find((c) => c.id === id);
}

export function getPackById(id: string): Pack | undefined {
  return packs.find((p) => p.id === id);
}

export function getPacksByCharacter(characterId: string): Pack[] {
  return packs.filter((p) => p.characterId === characterId);
}

export function getFullCollectionById(id: string): FullCollection | undefined {
  return fullCollections.find((fc) => fc.id === id);
}

export function getFullCollectionsByCharacter(
  characterId: string
): FullCollection[] {
  return fullCollections.filter((fc) => fc.characterId === characterId);
}

export function calculateCollectionDiscount(
  fc: FullCollection,
  allPacks: Pack[] = packs
): {
  total: number;
  price: number;
  discount: number;
} {
  const packPrices = fc.packIds
    .map((id) => allPacks.find((p) => p.id === id))
    .filter((p): p is Pack => Boolean(p))
    .reduce((sum, p) => sum + p.price, 0);
  const total = packPrices;
  const price = fc.price;
  const discount = total > 0 ? Math.round(((total - price) / total) * 100) : 0;
  return { total, price, discount };
}

export function totalImagesInCollection(
  fc: FullCollection,
  allPacks: Pack[] = packs
): number {
  return fc.packIds
    .map((id) => allPacks.find((p) => p.id === id))
    .filter((p): p is Pack => Boolean(p))
    .reduce((sum, p) => sum + p.imageCount, 0);
}

// --- AnimeArt ---

export type ArtCategory =
  | 'Latest'
  | 'Characters'
  | 'Pack Preview'
  | 'Wallpapers'
  | 'Original';

export type ArtFilterCategory = 'All' | ArtCategory;

export interface Artwork {
  id: string;
  title: string;
  character: string;
  category: ArtCategory;
  image: string;
  aspect: 'portrait' | 'landscape' | 'square';
  packId?: string;
  isPreview?: boolean;
  /** ISO-дата загрузки — для фильтра «Latest». */
  createdAt?: string;
}

// Пусто до наполнения через админку. Превью паков будут приходить из
// product_previews (Supabase), свободные арты — из той же формы в админке.
export const artworks: Artwork[] = [];

export function getArtworkById(id: string): Artwork | undefined {
  return artworks.find((a) => a.id === id);
}

// --- Projects (описания собственных проектов сайта — не витринный контент) ---

export type ProjectCategory = 'GAME' | 'SERVICE' | 'EXPERIMENT' | 'PROJECT';
export type ProjectStatus = 'Development' | 'Planned' | 'Released';

export interface Project {
  id: string;
  title: string;
  category: ProjectCategory;
  status: ProjectStatus;
  description: string;
  image: string;
  /** Куда ведёт проект: раздел этого сайта (route) или внешняя ссылка. */
  link?:
    | { kind: 'route'; route: 'packs' | 'animeart' | 'generate' | 'chat' | 'support' | 'projects' | 'world'; param?: string }
    | { kind: 'external'; url: string };
}

/** Новости/дневник «живого уголка» проектов — статичны, добавляются руками. */
export interface ProjectNewsEntry {
  id: string;
  /** ISO-дата, показываем как есть (без локализации). */
  date: string;
  projectId?: string;
  text: string;
}

export const projectNews: ProjectNewsEntry[] = [
  { id: 'news-portal-live', date: '2026-10-15', projectId: 'noyume-portal', text: 'Портал собран: чат персонажей, студия и галерея живут здесь же. Дальше — сюжеты и игры, по кусочкам.' },
  { id: 'news-chat-retry', date: '2026-10-16', projectId: 'chat-characters', text: 'Ответ персонажа теперь сам делает честный повтор при сбое сети — без двойного списания токенов.' },
  { id: 'news-gallery-filters', date: '2026-10-18', projectId: 'animeart', text: 'Фильтры галереи применяются сразу, без кнопки «Применить».' },
];

export const projects: Project[] = [
  { id: 'noyume-packs', title: 'NoYume Packs', category: 'SERVICE', status: 'Development', description: 'Digital anime packs — curated illustration collections for creators and fans.', image: 'https://images.pexels.com/photos/14442408/pexels-photo-14442408.jpeg?auto=compress&cs=tinysrgb&w=800', link: { kind: 'route', route: 'packs' } },
  { id: 'case-battle', title: 'Case Battle', category: 'GAME', status: 'Planned', description: 'Anime character battle project with case-opening mechanics.', image: 'https://images.pexels.com/photos/37053002/pexels-photo-37053002.jpeg?auto=compress&cs=tinysrgb&w=800' },
  { id: 'animeart', title: 'AnimeArt', category: 'PROJECT', status: 'Released', description: 'AI-assisted anime artwork gallery and creative showcase.', image: 'https://images.pexels.com/photos/38454106/pexels-photo-38454106.jpeg?auto=compress&cs=tinysrgb&w=800', link: { kind: 'route', route: 'animeart' } },
  { id: 'starlight', title: 'Starlight Engine', category: 'EXPERIMENT', status: 'Development', description: 'A lightweight visual novel engine built for web. Interactive storytelling with anime-style scenes.', image: 'https://images.pexels.com/photos/9667555/pexels-photo-9667555.jpeg?auto=compress&cs=tinysrgb&w=800' },
  { id: 'yume-radio', title: 'Yume Radio', category: 'EXPERIMENT', status: 'Planned', description: 'A 24/7 lo-fi anime radio stream with live visual backgrounds.', image: 'https://images.pexels.com/photos/957061/milky-way-starry-sky-night-sky-star-957061.jpeg?auto=compress&cs=tinysrgb&w=800' },
  { id: 'noyume-portal', title: 'NoYume Portal', category: 'SERVICE', status: 'Released', description: 'The central hub connecting all NoYume projects and content in one digital space.', image: 'https://images.pexels.com/photos/31768176/pexels-photo-31768176.jpeg?auto=compress&cs=tinysrgb&w=800', link: { kind: 'route', route: 'projects' } },
  { id: 'chat-characters', title: 'Character Chat', category: 'SERVICE', status: 'Released', description: 'Live conversations with characters — fresh engine, honest errors, smooth replies.', image: 'https://images.pexels.com/photos/12345064/pexels-photo-12345064.jpeg?auto=compress&cs=tinysrgb&w=800', link: { kind: 'route', route: 'chat' } },
  { id: 'generation-studio', title: 'Generation Studio', category: 'PROJECT', status: 'Released', description: 'AI studio for images — model picker, quality presets and honest load errors.', image: 'https://images.pexels.com/photos/3861969/pexels-photo-3861969.jpeg?auto=compress&cs=tinysrgb&w=800', link: { kind: 'route', route: 'generate' } },
];

// --- Wallpapers & Themes (оформление, не контент) ---

export type Season = 'winter' | 'spring' | 'summer' | 'autumn';

export interface WallpaperOption {
  id: string;
  name: string;
  /** URL картинки — или CSS-градиент (если начинается с 'linear-/radial-gradient'). */
  image: string;
  /** Системный сезонный: подсвечивается бейджем, предлагается по сезону. */
  season?: Season;
  /** Годовой набор сезонных фонов: '2026-2027'. */
  seasonYear?: string;
}

const baseWallpapers: WallpaperOption[] = [
  { id: 'default', name: 'Default Night Sky', image: '' },
  { id: 'sunset', name: 'Sunset', image: 'https://images.pexels.com/photos/8180039/pexels-photo-8180039.jpeg?auto=compress&cs=tinysrgb&w=1920' },
  { id: 'deep-space', name: 'Deep Space', image: 'https://images.pexels.com/photos/37269529/pexels-photo-37269529.jpeg?auto=compress&cs=tinysrgb&w=1920' },
  { id: 'anime-city', name: 'Anime Wallpaper', image: 'https://images.pexels.com/photos/1510610/pexels-photo-1510610.jpeg?auto=compress&cs=tinysrgb&w=1920' },
  { id: 'milky-way', name: 'Milky Way', image: 'https://images.pexels.com/photos/957061/milky-way-starry-sky-night-sky-star-957061.jpeg?auto=compress&cs=tinysrgb&w=1920' },
  { id: 'nebula', name: 'Nebula', image: 'https://images.pexels.com/photos/37269546/pexels-photo-37269546.jpeg?auto=compress&cs=tinysrgb&w=1920' },
];

/**
 * Годовой набор сезонных фонов. Сезонный год начинается в сентябре: осень
 * 2026 и зима 2026/27 — это набор «2026–2027». Наборы — чистый CSS, поэтому
 * ничего не грузится и работает офлайн; новый год добавляется одной записью.
 */
export interface SeasonalSet {
  id: string;
  label: string;
  /** Год начала сезонного года (сентябрь). */
  from: number;
  seasons: Record<Season, { name: string; image: string }>;
}

export const SEASONS: Season[] = ['autumn', 'winter', 'spring', 'summer'];

export const seasonalSets: SeasonalSet[] = [
  {
    id: '2026-2027',
    label: '2026 — 2027',
    from: 2026,
    seasons: {
      autumn: {
        name: 'Autumn',
        image: 'radial-gradient(ellipse at 25% 15%, rgba(255,106,0,0.35) 0%, transparent 55%), radial-gradient(ellipse at 80% 90%, rgba(124,77,255,0.4) 0%, transparent 55%), linear-gradient(180deg, #170f14 0%, #0b0709 100%)',
      },
      winter: {
        name: 'Winter Night',
        image: 'radial-gradient(ellipse at 20% 10%, rgba(125,169,238,0.35) 0%, transparent 55%), radial-gradient(ellipse at 85% 85%, rgba(173,216,255,0.22) 0%, transparent 55%), linear-gradient(180deg, #0f1522 0%, #0a0d15 100%)',
      },
      spring: {
        name: 'Sakura Bloom',
        image: 'radial-gradient(ellipse at 30% 15%, rgba(255,183,197,0.35) 0%, transparent 55%), radial-gradient(ellipse at 80% 90%, rgba(216,132,180,0.28) 0%, transparent 55%), linear-gradient(180deg, #1a1218 0%, #120b10 100%)',
      },
      summer: {
        name: 'Summer Tide',
        image: 'radial-gradient(ellipse at 25% 15%, rgba(64,199,214,0.32) 0%, transparent 55%), radial-gradient(ellipse at 80% 90%, rgba(255,196,120,0.2) 0%, transparent 55%), linear-gradient(180deg, #0e171b 0%, #08100f 100%)',
      },
    },
  },
  {
    id: '2027-2028',
    label: '2027 — 2028',
    from: 2027,
    seasons: {
      autumn: {
        name: 'Amber Fog',
        image: 'radial-gradient(ellipse at 20% 20%, rgba(255,170,64,0.32) 0%, transparent 55%), radial-gradient(ellipse at 80% 80%, rgba(150,64,32,0.4) 0%, transparent 55%), linear-gradient(180deg, #191008 0%, #0c0705 100%)',
      },
      winter: {
        name: 'Ice Aurora',
        image: 'radial-gradient(ellipse at 25% 10%, rgba(94,255,214,0.28) 0%, transparent 55%), radial-gradient(ellipse at 80% 85%, rgba(140,110,255,0.32) 0%, transparent 55%), linear-gradient(180deg, #08161a 0%, #070a12 100%)',
      },
      spring: {
        name: 'Wisteria Dawn',
        image: 'radial-gradient(ellipse at 30% 15%, rgba(186,150,255,0.32) 0%, transparent 55%), radial-gradient(ellipse at 80% 90%, rgba(255,180,220,0.24) 0%, transparent 55%), linear-gradient(180deg, #151020 0%, #0d0a14 100%)',
      },
      summer: {
        name: 'Neon Heat',
        image: 'radial-gradient(ellipse at 25% 15%, rgba(255,64,150,0.28) 0%, transparent 55%), radial-gradient(ellipse at 80% 90%, rgba(255,180,64,0.24) 0%, transparent 55%), linear-gradient(180deg, #1a0f16 0%, #0f0709 100%)',
      },
    },
  },
];

export const wallpapers: WallpaperOption[] = [
  ...baseWallpapers,
  ...seasonalSets.flatMap((set) =>
    SEASONS.map((season) => ({
      id: `season-${set.id}-${season}`,
      name: set.seasons[season].name,
      image: set.seasons[season].image,
      season,
      seasonYear: set.id,
    })),
  ),
];

/** Старые id сезонных фонов (до годовых наборов) — чтобы не потерять выбор. */
const LEGACY_SEASON_ALIAS: Record<string, string> = {
  'season-autumn': 'season-2026-2027-autumn',
  'season-winter': 'season-2026-2027-winter',
  'season-spring': 'season-2026-2027-spring',
  'season-summer': 'season-2026-2027-summer',
};

/** Приводит сохранённый id к текущей схеме (старые сезоны → годовой набор). */
export function resolveWallpaperId(id: string): string {
  return LEGACY_SEASON_ALIAS[id] ?? id;
}

/** Сезон по дате браузера: весна Mar–May, лето Jun–Aug, осень Sep–Nov, зима Dec–Feb. */
export function seasonOf(now: Date = new Date()): Season {
  const m = now.getMonth() + 1;
  if (m >= 3 && m <= 5) return 'spring';
  if (m >= 6 && m <= 8) return 'summer';
  if (m >= 9 && m <= 11) return 'autumn';
  return 'winter';
}

/** Годовой набор, к которому относится дата (сезонный год стартует в сентябре). */
export function seasonalSetFor(now: Date = new Date()): SeasonalSet {
  const startYear = now.getMonth() >= 8 ? now.getFullYear() : now.getFullYear() - 1;
  return (
    seasonalSets.find((set) => set.from === startYear) ??
    seasonalSets[seasonalSets.length - 1]
  );
}

/** Фон, который сейчас совпадает с реальным сезоном (по дате браузера). */
export function seasonalWallpaperId(now: Date = new Date()): string {
  return `season-${seasonalSetFor(now).id}-${seasonOf(now)}`;
}

/** Системный фон — это CSS-градиент, а не URL картинки. */
export function isCssBackground(image: string): boolean {
  return /(^|[^a-z])(linear|radial)-gradient\(/i.test(image);
}

export interface ThemeOption { id: string; name: string; status: 'active' | 'coming-soon'; }
export const themes: ThemeOption[] = [
  { id: 'modern', name: 'Modern', status: 'active' },
  { id: 'windows-xp', name: 'Windows XP', status: 'coming-soon' },
  { id: 'y2k', name: 'Y2K', status: 'coming-soon' },
  { id: 'frutiger-aero', name: 'Frutiger Aero', status: 'coming-soon' },
];
