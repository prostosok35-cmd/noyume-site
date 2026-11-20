import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Heart, Images, Package, Gamepad2, Users, MessageCircle, Sparkles } from 'lucide-react';
import { useRouter } from '@/router/Router';
import { useLang } from '@/context/LanguageContext';
import { useCatalog } from '@/context/CatalogContext';
import { useAdultMode } from '@/context/AdultModeContext';
import { subscribeGenerations, type GeneratedArt } from '@/data/generations';
import { fetchPublicGallery } from '@/services/userFiles';
import GeneratedArtCard from '@/components/GeneratedArtCard';
import { projects } from '@/data/content';
import ArtworkCard from '@/components/ArtworkCard';
import PackCard from '@/components/PackCard';
import SectionHeader from '@/components/SectionHeader';
import SmartImage from '@/components/SmartImage';

export default function Home() {
  const { navigate } = useRouter();
  const { t } = useLang();
  const { worlds, characters, packs, artworks } = useCatalog();
  const { adult } = useAdultMode();
  const visibleArtworks = artworks.filter((a) => !a.isAdult || adult);
  const [generations, setGenerations] = useState<readonly GeneratedArt[]>([]);
  const [community, setCommunity] = useState<readonly GeneratedArt[]>([]);

  useEffect(() => subscribeGenerations(setGenerations), []);

  // Публичная галерея: только работы, прошедшие ручную модерацию.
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
        /* галерея недоступна — локальная лента всё равно работает */
      });
    return () => {
      alive = false;
    };
  }, [adult]);

  const feed = useMemo(() => {
    const seen = new Set<string>();
    return [...community, ...generations]
      .filter((item) => {
        if (seen.has(item.imageUrl)) return false;
        seen.add(item.imageUrl);
        return true;
      })
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
      .slice(0, 10);
  }, [community, generations]);

  return (
    <div className="relative z-10">
      {/* Hero — компактный (план 2026-10-15: плиточная плотная компоновка) */}
      <section className="px-4 sm:px-6 lg:px-8 pt-24 pb-6">
        <div className="max-w-7xl mx-auto w-full grid lg:grid-cols-5 gap-8 items-center">
          <div className="reveal lg:col-span-3">
            <h1 className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight text-white leading-[1.05]">
              NOYUME
            </h1>
            <p className="mt-3 text-base text-yume-300 font-medium tracking-wide">
              {t.hero.tagline}
            </p>
            <p className="mt-3 text-graphite-300 max-w-md leading-relaxed">
              {t.hero.desc}
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <button onClick={() => navigate('packs')} className="btn-primary">
                {t.hero.explore}
                <ArrowRight size={16} />
              </button>
              <button onClick={() => navigate('generate')} className="btn-outline">
                <Sparkles size={16} />
                {t.nav.generate}
              </button>
              <button onClick={() => navigate('chat')} className="btn-outline">
                <MessageCircle size={16} />
                {t.nav.chat}
              </button>
              <button onClick={() => navigate('support')} className="btn-outline hidden sm:inline-flex">
                <Heart size={16} />
                {t.hero.supportNoYume}
              </button>
            </div>
          </div>

          {/* Hero visual — компактный тайл */}
          <div className="reveal relative lg:col-span-2">
            <div className="relative aspect-[3/2] max-w-md mx-auto">
              <div className="absolute inset-0 rounded-2xl overflow-hidden border border-white/10 shadow-2xl shadow-yume-500/10">
                <SmartImage
                  src={characters[0]?.cover ?? worlds.find((w) => w.cover)?.cover ?? ''} // персонаж → первая обложка мира
                  alt="NoYume"
                  fallbackLabel="NoYume"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-graphite-950/60 via-transparent to-transparent" />
              </div>
              <div className="absolute bottom-2 left-2 card p-2 flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-green-400 animate-pulse" />
                <span className="text-[11px] text-graphite-300">{t.hero.liveGallery}</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Worlds */}
      <section className="px-4 sm:px-6 lg:px-8 py-10">
        <div className="max-w-7xl mx-auto">
          <div className="reveal">
            <SectionHeader
              title={t.packs.worlds}
              subtitle={t.packs.selectWorld}
              action={
                <button
                  onClick={() => navigate('packs')}
                  className="btn-outline text-xs"
                >
                  {t.home.allPacks}
                  <ArrowRight size={14} />
                </button>
              }
            />
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {worlds.map((world, i) => {
              const worldName =
                (t.worlds as Record<string, string>)[world.nameKey] ?? world.nameKey;
              const chars = characters.filter((c) => c.worldId === world.id);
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
                        {chars.length}
                      </span>
                      <div className="absolute bottom-0 left-0 right-0 p-4">
                        <h3 className="font-semibold text-white text-sm group-hover:text-yume-300 transition-colors">
                          {worldName}
                        </h3>
                      </div>
                    </div>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Popular Characters */}
      <section className="px-4 sm:px-6 lg:px-8 py-10">
        <div className="max-w-7xl mx-auto">
          <div className="reveal">
            <SectionHeader
              title={t.packs.characters}
              subtitle={t.packs.moreCharacters}
            />
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {characters.slice(0, 6).map((char, i) => (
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
                    <span className="absolute top-3 right-3 badge bg-yume-500/20 text-yume-200 border border-yume-400/30">
                      <Package size={10} className="mr-1" />
                      {char.packIds.length} {t.character.packsCount}
                    </span>
                    <div className="absolute bottom-0 left-0 right-0 p-4">
                      <h3 className="font-semibold text-white text-sm group-hover:text-yume-300 transition-colors">
                        {char.name}
                      </h3>
                    </div>
                  </div>
                </button>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Featured Packs */}
      <section className="px-4 sm:px-6 lg:px-8 py-10">
        <div className="max-w-7xl mx-auto">
          <div className="reveal">
            <SectionHeader
              title={t.home.featuredPacks}
              subtitle={t.home.featuredPacksSub}
              action={
                <button
                  onClick={() => navigate('packs')}
                  className="btn-outline text-xs"
                >
                  {t.home.allPacks}
                  <ArrowRight size={14} />
                </button>
              }
            />
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {packs.slice(0, 6).map((pack, i) => (
              <div
                key={pack.id}
                className="reveal"
                style={{ transitionDelay: `${(i % 3) * 80}ms` }}
              >
                <PackCard
                  pack={pack}
                  characterName={characters.find((c) => c.id === pack.characterId)?.name}
                  onOpen={() => navigate('pack-detail', { id: pack.id })}
                />
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Latest AnimeArt */}
      <section className="px-4 sm:px-6 lg:px-8 py-10">
        <div className="max-w-7xl mx-auto">
          <div className="reveal">
            <SectionHeader
              title={t.home.latestArt}
              subtitle={t.home.latestArtSub}
              action={
                <button
                  onClick={() => navigate('animeart')}
                  className="btn-outline text-xs"
                >
                  {t.home.viewAll}
                  <ArrowRight size={14} />
                </button>
              }
            />
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
            {visibleArtworks.slice(0, 4).map((art, i) => (
              <div
                key={art.id}
                className="reveal"
                style={{ transitionDelay: `${i * 80}ms` }}
              >
                <ArtworkCard
                  artwork={art}
                  onClick={() => navigate('artwork-detail', { id: art.id })}
                />
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Projects */}
      <section className="px-4 sm:px-6 lg:px-8 py-10">
        <div className="max-w-7xl mx-auto">
          <div className="reveal">
            <SectionHeader
              title={t.home.projects}
              subtitle={t.home.projectsSub}
              action={
                <button
                  onClick={() => navigate('projects')}
                  className="btn-outline text-xs"
                >
                  {t.home.allProjects}
                  <ArrowRight size={14} />
                </button>
              }
            />
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {projects.slice(0, 3).map((project, i) => (
              <div
                key={project.id}
                className="reveal"
                style={{ transitionDelay: `${i * 80}ms` }}
              >
                <button
                  onClick={() => {
                    const link = projects.find((p) => p.id === project.id)?.link;
                    if (link?.kind === 'route') navigate(link.route as never);
                    else if (link?.kind === 'external') window.open(link.url, '_blank', 'noopener');
                    else navigate('projects');
                  }}
                  className="card card-hover overflow-hidden text-left w-full group"
                >
                  <div className="relative aspect-[16/10] overflow-hidden rounded-t-2xl">
                    <SmartImage
                      src={project.image}
                      alt={project.title}
                      fallbackLabel={project.title}
                      className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-graphite-950/80 to-transparent" />
                    <span className="absolute top-3 left-3 badge bg-graphite-950/70 text-graphite-200 backdrop-blur-sm border border-white/10">
                      {project.category === 'GAME' && <Gamepad2 size={10} className="mr-1" />}
                      {project.category === 'SERVICE' && <Package size={10} className="mr-1" />}
                      {project.category === 'PROJECT' && <Images size={10} className="mr-1" />}
                      {project.category === 'EXPERIMENT' && <Sparkles size={10} className="mr-1" />}
                      {project.category}
                    </span>
                  </div>
                  <div className="p-4">
                    <h3 className="font-semibold text-white text-sm group-hover:text-yume-300 transition-colors">
                      {project.title}
                    </h3>
                    <p className="mt-1 text-xs text-graphite-400 line-clamp-2">
                      {project.description}
                    </p>
                    <span
                      className={`mt-3 inline-block badge ${
                        project.status === 'Released'
                          ? 'bg-green-500/15 text-green-400'
                          : project.status === 'Development'
                          ? 'bg-yume-500/15 text-yume-300'
                          : 'bg-graphite-600/40 text-graphite-400'
                      }`}
                    >
                      {t.projects.status[project.status.toLowerCase() as keyof typeof t.projects.status] ?? project.status}
                    </span>
                  </div>
                </button>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Fresh AI generations (ТЗ Т-4) — лента видна только если есть генерации */}
      <section className="px-4 sm:px-6 lg:px-8 py-10">
        <div className="max-w-7xl mx-auto">
          <div className="reveal flex items-end justify-between mb-8">
            <div>
              <h2 className="section-title">{t.feed.title}</h2>
              <p className="mt-2 text-graphite-300">{t.feed.sub}</p>
            </div>
            <button onClick={() => navigate('generate')} className="btn-outline shrink-0">
              <Sparkles size={16} />
              {t.nav.generate}
            </button>
          </div>
          {feed.length > 0 ? (
            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-3">
              {feed.map((art) => (
                <GeneratedArtCard key={art.id} art={art} />
              ))}
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-white/15 p-10 text-center text-graphite-400">
              <button
                onClick={() => navigate('generate')}
                className="text-yume-300 hover:text-yume-200 font-medium"
              >
                {t.feed.empty}
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Support block */}
      <section className="px-4 sm:px-6 lg:px-8 py-10">
        <div className="max-w-4xl mx-auto">
          <div className="reveal card p-8 md:p-12 text-center">
            <div className="inline-flex p-3 rounded-2xl bg-yume-500/15 border border-yume-400/20 mb-4">
              <Heart size={24} className="text-yume-400" />
            </div>
            <h2 className="section-title">{t.home.supportTitle}</h2>
            <p className="mt-3 text-graphite-300 max-w-lg mx-auto">
              {t.home.supportDesc}
            </p>
            <div className="mt-6">
              <div className="flex items-center justify-between text-sm text-graphite-400 mb-2">
                <span>{t.home.projectGoal}</span>
                <span className="text-white font-medium">3 250 / 15 000 ₽</span>
              </div>
              <div className="h-2 rounded-full bg-graphite-700 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-yume-500 to-blossom-400 transition-all duration-700"
                  style={{ width: '21.7%' }}
                />
              </div>
            </div>
            <button
              onClick={() => navigate('support')}
              className="btn-primary mt-6"
            >
              <Heart size={16} />
              {t.home.supportBtn}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
