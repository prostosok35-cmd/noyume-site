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

export function calculateCollectionDiscount(fc: FullCollection): {
  total: number;
  price: number;
  discount: number;
} {
  const packPrices = fc.packIds
    .map((id) => getPackById(id))
    .filter((p): p is Pack => Boolean(p))
    .reduce((sum, p) => sum + p.price, 0);
  const total = packPrices;
  const price = fc.price;
  const discount = total > 0 ? Math.round(((total - price) / total) * 100) : 0;
  return { total, price, discount };
}

export function totalImagesInCollection(fc: FullCollection): number {
  return fc.packIds
    .map((id) => getPackById(id))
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
}

export const projects: Project[] = [
  { id: 'noyume-packs', title: 'NoYume Packs', category: 'SERVICE', status: 'Development', description: 'Digital anime packs — curated illustration collections for creators and fans.', image: 'https://images.pexels.com/photos/14442408/pexels-photo-14442408.jpeg?auto=compress&cs=tinysrgb&w=800' },
  { id: 'case-battle', title: 'Case Battle', category: 'GAME', status: 'Planned', description: 'Anime character battle project with case-opening mechanics.', image: 'https://images.pexels.com/photos/37053002/pexels-photo-37053002.jpeg?auto=compress&cs=tinysrgb&w=800' },
  { id: 'animeart', title: 'AnimeArt', category: 'PROJECT', status: 'Released', description: 'AI-assisted anime artwork gallery and creative showcase.', image: 'https://images.pexels.com/photos/38454106/pexels-photo-38454106.jpeg?auto=compress&cs=tinysrgb&w=800' },
  { id: 'starlight', title: 'Starlight Engine', category: 'EXPERIMENT', status: 'Development', description: 'A lightweight visual novel engine built for web. Interactive storytelling with anime-style scenes.', image: 'https://images.pexels.com/photos/9667555/pexels-photo-9667555.jpeg?auto=compress&cs=tinysrgb&w=800' },
  { id: 'yume-radio', title: 'Yume Radio', category: 'EXPERIMENT', status: 'Planned', description: 'A 24/7 lo-fi anime radio stream with live visual backgrounds.', image: 'https://images.pexels.com/photos/957061/milky-way-starry-sky-night-sky-star-957061.jpeg?auto=compress&cs=tinysrgb&w=800' },
  { id: 'noyume-portal', title: 'NoYume Portal', category: 'SERVICE', status: 'Released', description: 'The central hub connecting all NoYume projects and content in one digital space.', image: 'https://images.pexels.com/photos/31768176/pexels-photo-31768176.jpeg?auto=compress&cs=tinysrgb&w=800' },
];

// --- Wallpapers & Themes (оформление, не контент) ---

export interface WallpaperOption { id: string; name: string; image: string; }
export const wallpapers: WallpaperOption[] = [
  { id: 'default', name: 'Default Night Sky', image: '' },
  { id: 'sunset', name: 'Sunset', image: 'https://images.pexels.com/photos/8180039/pexels-photo-8180039.jpeg?auto=compress&cs=tinysrgb&w=1920' },
  { id: 'deep-space', name: 'Deep Space', image: 'https://images.pexels.com/photos/37269529/pexels-photo-37269529.jpeg?auto=compress&cs=tinysrgb&w=1920' },
  { id: 'anime-city', name: 'Anime Wallpaper', image: 'https://images.pexels.com/photos/1510610/pexels-photo-1510610.jpeg?auto=compress&cs=tinysrgb&w=1920' },
  { id: 'milky-way', name: 'Milky Way', image: 'https://images.pexels.com/photos/957061/milky-way-starry-sky-night-sky-star-957061.jpeg?auto=compress&cs=tinysrgb&w=1920' },
  { id: 'nebula', name: 'Nebula', image: 'https://images.pexels.com/photos/37269546/pexels-photo-37269546.jpeg?auto=compress&cs=tinysrgb&w=1920' },
];

export interface ThemeOption { id: string; name: string; status: 'active' | 'coming-soon'; }
export const themes: ThemeOption[] = [
  { id: 'modern', name: 'Modern', status: 'active' },
  { id: 'windows-xp', name: 'Windows XP', status: 'coming-soon' },
  { id: 'y2k', name: 'Y2K', status: 'coming-soon' },
  { id: 'frutiger-aero', name: 'Frutiger Aero', status: 'coming-soon' },
];
