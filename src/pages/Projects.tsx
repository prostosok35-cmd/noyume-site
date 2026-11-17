import { Gamepad2, Package, Images, FlaskConical, ArrowRight, ExternalLink, Newspaper, MessageCircle } from 'lucide-react';
import { useMemo, useState } from 'react';
import { projects, projectNews, type ProjectCategory } from '@/data/content';
import { useRouter } from '@/router/Router';
import { useLang } from '@/context/LanguageContext';
import SmartImage from '@/components/SmartImage';

const categoryIcon: Record<ProjectCategory, typeof Gamepad2> = {
  GAME: Gamepad2,
  SERVICE: Package,
  PROJECT: Images,
  EXPERIMENT: FlaskConical,
};

type FilterKey = 'all' | ProjectCategory;

export default function Projects() {
  const { navigate } = useRouter();
  const { t } = useLang();
  const [filter, setFilter] = useState<FilterKey>('all');

  const filters: { key: FilterKey; label: string }[] = useMemo(
    () => [
      { key: 'all', label: t.projects.filterAll },
      { key: 'GAME', label: t.projects.catGame },
      { key: 'SERVICE', label: t.projects.catService },
      { key: 'PROJECT', label: t.projects.catProject },
      { key: 'EXPERIMENT', label: t.projects.catExperiment },
    ],
    [t]
  );

  const visible = useMemo(
    () => (filter === 'all' ? projects : projects.filter((p) => p.category === filter)),
    [filter]
  );

  const newsTitleById = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of projects) map.set(p.id, p.title);
    return map;
  }, []);

  return (
    <div className="relative z-10 px-4 sm:px-6 lg:px-8 pt-24 pb-12">
      <div className="max-w-7xl mx-auto">
        <div className="reveal mb-8">
          <h1 className="font-display text-3xl md:text-4xl font-bold text-white">
            {t.projects.title}
          </h1>
          <p className="mt-2 text-graphite-400">
            {t.projects.desc}
          </p>
        </div>

        {/* Фильтр по категориям — выбранный чип, как в галерее */}
        <div className="reveal mb-6 flex flex-wrap gap-2">
          {filters.map((f) => (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className={`px-3.5 py-1.5 rounded-full text-xs border transition-colors ${
                filter === f.key
                  ? 'bg-yume-500/20 border-yume-400/40 text-yume-200'
                  : 'bg-white/[0.03] border-white/10 text-graphite-400 hover:text-white hover:bg-white/[0.06]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {/* Карточки проектов — «всё, что есть на сайте» */}
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {visible.map((project, i) => {
            const Icon = categoryIcon[project.category];
            const onSite = project.link?.kind === 'route';
            const openProject = () => {
              if (project.link?.kind === 'route') navigate(project.link.route);
              else if (project.link?.kind === 'external') window.open(project.link.url, '_blank', 'noopener');
            };
            return (
              <div
                key={project.id}
                className="reveal"
                style={{ transitionDelay: `${(i % 3) * 80}ms` }}
              >
                <div
                  role={project.link ? 'button' : undefined}
                  tabIndex={project.link ? 0 : undefined}
                  onClick={openProject}
                  onKeyDown={(e) => {
                    if (project.link && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault();
                      openProject();
                    }
                  }}
                  className={`card card-hover overflow-hidden h-full group ${project.link ? 'cursor-pointer' : ''}`}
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
                      <Icon size={10} className="mr-1" />
                      {project.category}
                    </span>
                  </div>
                  <div className="p-5">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-semibold text-white group-hover:text-yume-300 transition-colors">
                        {project.title}
                      </h3>
                      <span
                        className={`badge shrink-0 ${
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
                    <p className="mt-2 text-sm text-graphite-400 leading-relaxed">
                      {project.description}
                    </p>
                    {project.link ? (
                      <span className="mt-4 text-xs text-yume-400 hover:text-yume-300 flex items-center gap-1 transition-colors">
                        {onSite ? t.projects.openSection : t.projects.openExternal}
                        {onSite ? <ArrowRight size={12} /> : <ExternalLink size={12} />}
                      </span>
                    ) : (
                      <span className="mt-4 text-xs text-graphite-500 flex items-center gap-1">
                        <MessageCircle size={12} />
                        {t.projects.inFuture}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Новости — живой дневник того, что меняется прямо сейчас */}
        <div className="reveal mt-12">
          <div className="flex items-center gap-2 mb-4">
            <Newspaper size={18} className="text-yume-300" />
            <h2 className="font-display text-xl font-bold text-white">{t.projects.newsTitle}</h2>
          </div>
          <div className="space-y-3">
            {projectNews.map((n) => (
              <button
                key={n.id}
                onClick={() => {
                  if (!n.projectId) return;
                  const p = projects.find((x) => x.id === n.projectId);
                  if (p?.link?.kind === 'route') navigate(p.link.route);
                  else navigate('projects');
                }}
                className="card w-full text-left p-4 flex flex-col sm:flex-row sm:items-start gap-2 sm:gap-4 card-hover group"
              >
                {n.image && (
                  <span className="aspect-[16/10] w-full shrink-0 overflow-hidden rounded-lg border border-white/10 sm:w-28">
                    <SmartImage
                      src={n.image}
                      alt=""
                      className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                  </span>
                )}
                <span className="text-xs text-graphite-500 sm:min-w-[5.5rem] tabular-nums">{n.date}</span>
                <div className="flex-1">
                  {n.projectId && (
                    <span className="text-[10px] uppercase tracking-wider text-yume-300/80">
                      {newsTitleById.get(n.projectId) ?? ''}
                    </span>
                  )}
                  <p className="text-sm text-graphite-300 leading-relaxed group-hover:text-graphite-200 transition-colors">
                    {n.text}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
