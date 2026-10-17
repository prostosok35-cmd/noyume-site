import { Heart, ExternalLink, Sparkles, Rocket, Palette } from 'lucide-react';
import { useLang } from '@/context/LanguageContext';

export default function Support() {
  const { t } = useLang();
  const current = 3250;
  const goal = 15000;
  const percent = Math.round((current / goal) * 100);

  const supportGoals = [
    { icon: Palette, title: t.support.goals.artwork.title, desc: t.support.goals.artwork.desc },
    { icon: Rocket, title: t.support.goals.projects.title, desc: t.support.goals.projects.desc },
    { icon: Sparkles, title: t.support.goals.growing.title, desc: t.support.goals.growing.desc },
  ];

  return (
    <div className="relative z-10 px-4 sm:px-6 lg:px-8 pt-24 pb-12">
      <div className="max-w-4xl mx-auto">
        <div className="reveal text-center mb-10">
          <div className="inline-flex p-3 rounded-2xl bg-yume-500/15 border border-yume-400/20 mb-4">
            <Heart size={28} className="text-yume-400" />
          </div>
          <h1 className="font-display text-3xl md:text-4xl font-bold text-white">
            {t.support.title}
          </h1>
          <p className="mt-3 text-graphite-300 max-w-lg mx-auto leading-relaxed">
            {t.support.desc}
          </p>
        </div>

        {/* Progress bar */}
        <div className="reveal card p-6 md:p-8">
          <div className="flex items-center justify-between mb-3">
            <span className="text-sm text-graphite-400">{t.support.projectGoal}</span>
            <span className="text-sm font-semibold text-white tabular-nums">
              {current.toLocaleString('ru-RU')} / {goal.toLocaleString('ru-RU')} ₽
            </span>
          </div>
          <div className="h-3 rounded-full bg-graphite-700 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-yume-500 to-blossom-400 transition-all duration-1000"
              style={{ width: `${percent}%` }}
            />
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-graphite-500">
            <span>{percent}% {t.support.funded}</span>
            <span>{(goal - current).toLocaleString('ru-RU')} ₽ {t.support.toGo}</span>
          </div>

          <button className="btn-primary w-full mt-6">
            <Heart size={16} />
            {t.support.supportBtn}
            <ExternalLink size={14} />
          </button>
          <p className="mt-3 text-xs text-graphite-500 text-center">
            {t.support.demoNote}
          </p>
        </div>

        {/* Goals */}
        <div className="grid sm:grid-cols-3 gap-4 mt-8">
          {supportGoals.map((goal, i) => (
            <div
              key={goal.title}
              className="reveal card p-5 text-center"
              style={{ transitionDelay: `${i * 80}ms` }}
            >
              <div className="inline-flex p-2.5 rounded-xl bg-yume-500/10 border border-yume-400/20 mb-3">
                <goal.icon size={20} className="text-yume-400" />
              </div>
              <h3 className="font-semibold text-white text-sm">{goal.title}</h3>
              <p className="mt-1 text-xs text-graphite-400">{goal.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
