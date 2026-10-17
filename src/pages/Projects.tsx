import { Gamepad2, Package, Images, FlaskConical, ArrowRight } from 'lucide-react';
import { projects, type ProjectCategory } from '@/data/content';
import { useLang } from '@/context/LanguageContext';
import SmartImage from '@/components/SmartImage';

const categoryIcon: Record<ProjectCategory, typeof Gamepad2> = {
  GAME: Gamepad2,
  SERVICE: Package,
  PROJECT: Images,
  EXPERIMENT: FlaskConical,
};

export default function Projects() {
  const { t } = useLang();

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

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {projects.map((project, i) => {
            const Icon = categoryIcon[project.category];
            return (
              <div
                key={project.id}
                className="reveal"
                style={{ transitionDelay: `${(i % 3) * 80}ms` }}
              >
                <div className="card card-hover overflow-hidden h-full group">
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
                    <button className="mt-4 text-xs text-yume-400 hover:text-yume-300 flex items-center gap-1 transition-colors">
                      {t.projects.learnMore}
                      <ArrowRight size={12} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
