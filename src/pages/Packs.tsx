import { ArrowRight, Users } from 'lucide-react';
import { useRouter } from '@/router/Router';
import { useLang } from '@/context/LanguageContext';
import { useCatalog } from '@/context/CatalogContext';
import { getCharactersByWorld, type WorldId } from '@/data/content';
import SmartImage from '@/components/SmartImage';

export default function Packs() {
  const { navigate } = useRouter();
  const { t } = useLang();
  // Миры из БД (админка) с фолбэком на статику.
  const { worlds, loading, error } = useCatalog();

  return (
    <div className="relative z-10 px-4 sm:px-6 lg:px-8 pt-24 pb-12">
      <div className="max-w-7xl mx-auto">
        <div className="reveal mb-8">
          <h1 className="font-display text-3xl md:text-4xl font-bold text-white">
            {t.packs.title}
          </h1>
          <p className="mt-2 text-graphite-400">
            {t.packs.selectWorld}
          </p>
        </div>

        {/* Worlds grid */}
        {error && (
          <p className="text-sm text-amber-300 mb-4">Каталог недоступен ({error}) — показаны базовые миры.</p>
        )}
        {loading && !error ? (
          <p className="text-graphite-500 text-sm">Загрузка миров…</p>
        ) : worlds.length === 0 ? (
          <p className="text-graphite-500">Миров пока нет.</p>
        ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {worlds.map((world, i) => {
            const worldName =
              (t.worlds as Record<string, string>)[world.nameKey] ?? world.nameKey;
            const chars = getCharactersByWorld(world.id as WorldId);
            return (
              <div
                key={world.id}
                className="reveal"
                style={{ transitionDelay: `${(i % 3) * 80}ms` }}
              >
                <button
                  onClick={() => navigate('world', { worldId: world.id })}
                  className="card card-hover overflow-hidden text-left w-full group"
                >
                  <div className="relative aspect-[16/9] overflow-hidden rounded-t-2xl">
                    <SmartImage
                      src={chars[0]?.cover ?? world.cover ?? ''} // персонаж → обложка мира
                      alt={worldName}
                      fallbackLabel={worldName}
                      className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-graphite-950/80 via-graphite-950/20 to-transparent" />
                    <span className="absolute top-3 right-3 badge bg-graphite-950/70 text-graphite-200 backdrop-blur-sm border border-white/10">
                      <Users size={10} className="mr-1" />
                      {chars.length} {t.character.packsCount === 'packs' ? 'chars' : t.character.packsCount}
                    </span>
                    <div className="absolute bottom-0 left-0 right-0 p-4">
                      <h3 className="font-semibold text-white group-hover:text-yume-300 transition-colors">
                        {worldName}
                      </h3>
                    </div>
                  </div>
                  <div className="flex items-center justify-between px-4 py-3">
                    <span className="text-xs text-graphite-400">
                      {chars.length > 0
                        ? `${chars.length} ${t.packs.characters.toLowerCase()}`
                        : t.packs.moreCharacters}
                    </span>
                    <span className="btn-outline text-xs py-2 px-3">
                      {t.packs.viewPack}
                      <ArrowRight size={12} />
                    </span>
                  </div>
                </button>
              </div>
            );
          })}
          </div>
        )}
      </div>
    </div>
  );
}
