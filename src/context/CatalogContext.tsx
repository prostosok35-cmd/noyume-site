import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import supabase from '@/utils/supabase';
import { mediaUrl } from '@/utils/media';
import { worlds as staticWorlds, characters as staticCharacters, type World, type Character } from '@/data/content';

/**
 * Живой каталог витрины: миры и персонажи из Supabase (то, что правят в
 * админке). Статические данные из content.ts выступают посевом/фолбэком:
 * - пока в БД нет ни строки — показываем статику, чтобы сайт не был пустым;
 * - как только БД отвечает, она полностью замещает статику.
 * DB-строки мапятся в витринные World/Character: slug → id (роутинг),
 * cover_url → cover (с абсолютным URL Storage).
 */

interface CatalogData {
  worlds: World[];
  characters: Character[];
  /** true, пока идёт первый запрос к БД. */
  loading: boolean;
  /** Сообщение об ошибке сети БД (витрина при этом работает на статике). */
  error: string | null;
}

const CatalogContext = createContext<CatalogData>({
  worlds: staticWorlds,
  characters: staticCharacters,
  loading: true,
  error: null,
});

interface DbWorld {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  cover_url: string | null;
  is_active: boolean;
  sort_order: number;
}

interface DbCharacter {
  id: string;
  world_id: string;
  slug: string;
  name: string;
  description: string | null;
  cover_url: string | null;
  is_active: boolean;
  sort_order: number;
}

export function CatalogProvider({ children }: { children: ReactNode }) {
  const [worlds, setWorlds] = useState<World[]>(staticWorlds);
  const [characters, setCharacters] = useState<Character[]>(staticCharacters);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;

    (async () => {
      const [worldsRes, charsRes] = await Promise.all([
        supabase
          .from('worlds')
          .select('id, slug, name, description, cover_url, is_active, sort_order')
          .eq('is_active', true)
          .order('sort_order', { ascending: true }),
        supabase
          .from('characters')
          .select('id, world_id, slug, name, description, cover_url, is_active, sort_order')
          .eq('is_active', true)
          .order('sort_order', { ascending: true }),
      ]);

      if (!alive) return;
      setLoading(false);

      if (worldsRes.error || charsRes.error) {
        setError(worldsRes.error?.message ?? charsRes.error?.message ?? 'Ошибка загрузки каталога');
        return;
      }

      const dbWorlds = (worldsRes.data ?? []) as DbWorld[];
      // БД пуста (ещё ничего не добавили через админку) — остаёмся на статике,
      // чтобы витрина не откатилась в пустоту.
      if (dbWorlds.length === 0) return;

      const dbChars = (charsRes.data ?? []) as DbCharacter[];

      setWorlds(
        dbWorlds.map((w) => ({
          id: w.slug as World['id'], // роутинг живёт по slug
          nameKey: w.name, // живое имя из БД вместо ключа переводов
          cover: mediaUrl(w.cover_url) || '', // обложка из Storage → витрина
          hasContent: dbChars.some((c) => c.world_id === w.id),
        })),
      );
      setCharacters(
        dbChars.map((c) => ({
          id: c.slug,
          name: c.name,
          /** uuid мира → slug: витрина роутится по slug. */
          worldId: (dbWorlds.find((w) => w.id === c.world_id)?.slug ?? '') as World['id'],
          cover: mediaUrl(c.cover_url) || '',
          packIds: [],
          collectionIds: [],
        })),
      );
    })().catch((e) => {
      if (!alive) return;
      setLoading(false);
      setError(e instanceof Error ? e.message : 'Ошибка загрузки каталога');
    });

    return () => {
      alive = false;
    };
  }, []);

  return (
    <CatalogContext.Provider value={{ worlds, characters, loading, error }}>
      {children}
    </CatalogContext.Provider>
  );
}

export function useCatalog(): CatalogData {
  return useContext(CatalogContext);
}
