import { ArrowLeft, ArrowRight, Users, Sparkles } from 'lucide-react';
import { useRouter } from '@/router/Router';
import { useLang } from '@/context/LanguageContext';
import { useCatalog } from '@/context/CatalogContext';
import SmartImage from '@/components/SmartImage';

interface WorldPageProps {
  worldId: string;
}

export default function WorldPage({ worldId }: WorldPageProps) {
  const { navigate } = useRouter();
  const { t } = useLang();
  const { worlds, characters } = useCatalog();
  const world = worlds.find((w) => w.id === worldId);

  if (!world) {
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

  const worldName = (t.worlds as Record<string, string>)[world.nameKey] ?? world.nameKey;
  const chars = characters.filter((c) => c.worldId === world.id);

  return (
    <div className="relative z-10 px-4 sm:px-6 lg:px-8 pt-24 pb-12">
      <div className="max-w-7xl mx-auto">
        <button
          onClick={() => navigate('packs')}
          className="reveal btn-outline mb-6 text-xs"
        >
          <ArrowLeft size={14} />
          {t.packs.title}
        </button>

        {/* World header */}
        <div className="reveal mb-8">
          <h1 className="font-display text-3xl md:text-4xl font-bold text-white">
            {worldName}
          </h1>
          <p className="mt-2 text-graphite-400">
            {t.packs.characters}
          </p>
        </div>

        {/* Characters grid */}
        {chars.length > 0 ? (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {chars.map((char, i) => (
              <div
                key={char.id}
                className="reveal"
                style={{ transitionDelay: `${(i % 3) * 80}ms` }}
              >
                <button
                  onClick={() => navigate('character', { characterId: char.id })}
                  className="card card-hover overflow-hidden text-left w-full group"
                >
                  <div className="relative aspect-[4/5] overflow-hidden rounded-t-2xl">
                    <SmartImage
                      src={char.cover}
                      alt={char.name}
                      fallbackLabel={char.name}
                      className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-graphite-950/80 via-graphite-950/20 to-transparent" />
                    <span className="absolute top-3 right-3 badge bg-graphite-950/70 text-graphite-200 backdrop-blur-sm border border-white/10">
                      <Users size={10} className="mr-1" />
                      {char.packIds.length} {t.character.packsCount}
                    </span>
                    <div className="absolute bottom-0 left-0 right-0 p-4">
                      <h3 className="font-semibold text-white group-hover:text-yume-300 transition-colors">
                        {char.name}
                      </h3>
                    </div>
                  </div>
                  <div className="flex items-center justify-between px-4 py-3">
                    <span className="text-xs text-graphite-400">
                      {char.packIds.length} {t.character.packsCount}
                    </span>
                    <span className="btn-outline text-xs py-2 px-3">
                      {t.character.previewPack}
                      <ArrowRight size={12} />
                    </span>
                  </div>
                </button>
              </div>
            ))}
          </div>
        ) : (
          /* Empty state */
          <div className="reveal card p-12 text-center max-w-md mx-auto">
            <div className="inline-flex p-3 rounded-2xl bg-yume-500/10 border border-yume-400/20 mb-4">
              <Sparkles size={24} className="text-yume-400" />
            </div>
            <p className="text-graphite-300 text-lg font-medium">
              {t.packs.moreCharacters}
            </p>
            <p className="mt-2 text-sm text-graphite-500">
              {worldName}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
