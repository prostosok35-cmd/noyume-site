import { Github, Mail, Heart } from 'lucide-react';
import { useRouter } from '@/router/Router';
import { useLang } from '@/context/LanguageContext';

export default function Footer() {
  const { navigate } = useRouter();
  const { t } = useLang();

  return (
    <footer className="relative z-10 mt-20 border-t border-white/5">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="flex flex-col md:flex-row items-center justify-between gap-6">
          <div>
            <button
              onClick={() => navigate('home')}
              className="font-display text-lg font-bold text-white hover:text-yume-300 transition-colors"
            >
              No<span className="text-yume-400">Yume</span>
            </button>
            <p className="mt-1 text-sm text-graphite-400">
              {t.footer.tagline}
            </p>
          </div>

          <div className="flex items-center gap-4">
            <a
              href="#"
              className="p-2.5 rounded-lg border border-white/10 text-graphite-400 hover:text-white hover:border-white/20 transition-all"
              aria-label="GitHub"
            >
              <Github size={18} />
            </a>
            <a
              href="#"
              className="p-2.5 rounded-lg border border-white/10 text-graphite-400 hover:text-white hover:border-white/20 transition-all"
              aria-label="Email"
            >
              <Mail size={18} />
            </a>
          </div>
        </div>

        <div className="mt-8 pt-6 border-t border-white/5 flex flex-col sm:flex-row items-center justify-between gap-3">
          <p className="text-xs text-graphite-500">
            © {new Date().getFullYear()} NoYume. {t.footer.rights}
          </p>
          <p className="text-xs text-graphite-500 flex items-center gap-1.5">
            {t.footer.madeWith} <Heart size={12} className="text-yume-400" /> {t.footer.forFans}
          </p>
        </div>
      </div>
    </footer>
  );
}
