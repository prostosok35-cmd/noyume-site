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

export interface ProductAttribute {
  label: string;
  value: string;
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
  /** 18+ пак: обложка и превью скрыты без подтверждённого возраста. */
  isAdult: boolean;
  /** Характеристики товара для карточки (формат, разрешение, состав). */
  attributes?: ProductAttribute[];
}

export interface FullCollection {
  id: string;
  characterId: string;
  worldId: WorldId;
  nameKey: string;
  packIds: string[];
  price: number;
  quality: string;
  attributes?: ProductAttribute[];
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
  /** Превью принадлежит 18+ паку — вне взрослого режима не показывается. */
  isAdult?: boolean;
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
  /** Обложка в стиле проекта; новости используют тот же набор, что и карточки. */
  image?: string;
  text: string;
}

export const projectNews: ProjectNewsEntry[] = [
  { id: 'news-portal-live', date: '2026-10-15', projectId: 'noyume-portal', image: '/art/cover-noyume-portal.webp', text: 'Портал собран: чат персонажей, студия и галерея живут здесь же. Дальше — сюжеты и игры, по кусочкам.' },
  { id: 'news-chat-retry', date: '2026-10-16', projectId: 'chat-characters', image: '/art/cover-chat-characters.webp', text: 'Ответ персонажа теперь сам делает честный повтор при сбое сети — без двойного списания токенов.' },
  { id: 'news-gallery-filters', date: '2026-10-18', projectId: 'animeart', image: '/art/cover-animeart.webp', text: 'Фильтры галереи применяются сразу, без кнопки «Применить».' },
];

export const projects: Project[] = [
  // Обложки — та же арт-серия, что и обои (scripts/generate-art.mjs).
  { id: 'noyume-packs', title: 'NoYume Packs', category: 'SERVICE', status: 'Development', description: 'Digital anime packs — curated illustration collections for creators and fans.', image: '/art/cover-noyume-packs.webp', link: { kind: 'route', route: 'packs' } },
  { id: 'case-battle', title: 'Case Battle', category: 'GAME', status: 'Planned', description: 'Anime character battle project with case-opening mechanics.', image: '/art/cover-case-battle.webp' },
  { id: 'animeart', title: 'AnimeArt', category: 'PROJECT', status: 'Released', description: 'AI-assisted anime artwork gallery and creative showcase.', image: '/art/cover-animeart.webp', link: { kind: 'route', route: 'animeart' } },
  { id: 'starlight', title: 'Starlight Engine', category: 'EXPERIMENT', status: 'Development', description: 'A lightweight visual novel engine built for web. Interactive storytelling with anime-style scenes.', image: '/art/cover-starlight.webp' },
  { id: 'yume-radio', title: 'Yume Radio', category: 'EXPERIMENT', status: 'Planned', description: 'A 24/7 lo-fi anime radio stream with live visual backgrounds.', image: '/art/cover-yume-radio.webp' },
  { id: 'noyume-portal', title: 'NoYume Portal', category: 'SERVICE', status: 'Released', description: 'The central hub connecting all NoYume projects and content in one digital space.', image: '/art/cover-noyume-portal.webp', link: { kind: 'route', route: 'projects' } },
  { id: 'chat-characters', title: 'Character Chat', category: 'SERVICE', status: 'Released', description: 'Live conversations with characters — fresh engine, honest errors, smooth replies.', image: '/art/cover-chat-characters.webp', link: { kind: 'route', route: 'chat' } },
  { id: 'generation-studio', title: 'Generation Studio', category: 'PROJECT', status: 'Released', description: 'AI studio for images — model picker, quality presets and honest load errors.', image: '/art/cover-generation-studio.webp', link: { kind: 'route', route: 'generate' } },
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

/**
 * Арт — одна серия, нарисованная подключённой моделью (scripts/generate-art.mjs):
 * ночь, млечный путь, тёплые огни в долине. WebP 1920×1080 — 200–370 КБ.
 */
const baseWallpapers: WallpaperOption[] = [
  { id: 'default', name: 'Night Sky', image: '' },
  // Сцены тем: XP — Bliss, Y2K — жидкий хром. Это часть стиля темы, но их
  // можно включить и отдельно, как обычные обои.
  { id: 'theme-xp-bliss', name: 'Bliss (Windows XP)', image: '/wallpapers/theme-xp-bliss.svg' },
  { id: 'theme-y2k-chrome', name: 'Liquid Chrome (Y2K)', image: '/wallpapers/theme-y2k-chrome.svg' },
  { id: 'wall-night', name: 'Moonlit Valley', image: '/art/wall-night.webp' },
  { id: 'wall-autumn', name: 'Amber Valley', image: '/art/wall-autumn.webp' },
  { id: 'wall-winter', name: 'Aurora Lake', image: '/art/wall-winter.webp' },
  { id: 'wall-spring', name: 'Sakura Moon', image: '/art/wall-spring.webp' },
  { id: 'wall-summer', name: 'Fireworks Bay', image: '/art/wall-summer.webp' },
];

/**
 * Годовой набор сезонных фонов. Сезонный год начинается в сентябре: осень
 * 2026 и зима 2026/27 — это набор «2026–2027». Картинки — SVG в public/
 * (генерируются scripts/generate-wallpapers.mjs), поэтому они работают
 * офлайн и не зависят от внешних фотостоков. Новый год добавляется одной
 * записью и запуском генератора.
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
      autumn: { name: 'Amber Valley', image: '/art/wall-autumn.webp' },
      winter: { name: 'Aurora Lake', image: '/art/wall-winter.webp' },
      spring: { name: 'Sakura Moon', image: '/art/wall-spring.webp' },
      summer: { name: 'Fireworks Bay', image: '/art/wall-summer.webp' },
    },
  },
  {
    id: '2027-2028',
    label: '2027 — 2028',
    from: 2027,
    seasons: {
      autumn: { name: 'Amber Fog', image: '/art/wall-amber-fog.webp' },
      winter: { name: 'Ice Crystals', image: '/art/wall-ice-crystals.webp' },
      spring: { name: 'Wisteria Dawn', image: '/art/wall-wisteria.webp' },
      summer: { name: 'Neon Heat', image: '/art/wall-neon-heat.webp' },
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

/**
 * Старые id фонов — чтобы у тех, кто уже выбрал обои, выбор не слетел:
 * сезоны до годовых наборов и прежние SVG-обои, заменённые арт-серией.
 */
const LEGACY_SEASON_ALIAS: Record<string, string> = {
  'season-autumn': 'season-2026-2027-autumn',
  'season-winter': 'season-2026-2027-winter',
  'season-spring': 'season-2026-2027-spring',
  'season-summer': 'season-2026-2027-summer',
  sunset: 'wall-autumn',
  'deep-space': 'wall-night',
  'anime-city': 'wall-spring',
  'milky-way': 'wall-night',
  nebula: 'wall-winter',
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
  { id: 'windows-xp', name: 'Windows XP', status: 'active' },
  { id: 'y2k', name: 'Y2K', status: 'active' },
  { id: 'frutiger-aero', name: 'Frutiger Aero', status: 'coming-soon' },
];
