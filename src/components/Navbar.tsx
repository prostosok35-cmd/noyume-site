import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Menu, X, Palette, Settings as SettingsIcon, Wand2, MessageCircle, Package, FolderCode, LifeBuoy, Sparkles, Gamepad2, Crown } from 'lucide-react';
import { useRouter } from '@/router/Router';
import { useLang } from '@/context/LanguageContext';
import YumeBadge from './YumeBadge';
import AdultModeToggle from './AdultModeToggle';

interface NavbarProps {
  onOpenAppearance: () => void;
}

const icons = { animeart: Sparkles, generate: Wand2, chat: MessageCircle, subscription: Crown, game: Gamepad2, packs: Package, projects: FolderCode, support: LifeBuoy } as const;

/**
 * Верхняя навигация: единый tab-набор, виден на всех роутах.
 * Активный таб подсвечивается фоном и underline-индикатором;
 * вложенные роуты (pack/world/character/artwork-detail) относятся
 * к родительскому табу через isActive.
 */
export default function Navbar({ onOpenAppearance }: NavbarProps) {
  const { route, navigate } = useRouter();
  const { lang, setLang, t } = useLang();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 20);
    window.addEventListener('scroll', onScroll);
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const navItems = [
    { route: 'animeart', label: t.nav.animeart },
    { route: 'generate', label: t.nav.generate },
    { route: 'chat', label: t.nav.chat },
    { route: 'subscription', label: t.nav.subscription },
    { route: 'game', label: t.nav.game },
    { route: 'packs', label: t.nav.packs },
    { route: 'projects', label: t.nav.projects },
    { route: 'support', label: t.nav.support },
  ] as const;

  const handleNavigate = (r: 'home' | (typeof navItems)[number]['route']) => {
    navigate(r);
    setMobileOpen(false);
  };

  const isActive = (itemRoute: string) =>
    route === itemRoute ||
    (route === 'pack-detail' && itemRoute === 'packs') ||
    (route === 'artwork-detail' && itemRoute === 'animeart') ||
    (route === 'world' && itemRoute === 'packs') ||
    (route === 'character' && itemRoute === 'packs') ||
    (route === 'edit' && itemRoute === 'generate');

  return (
    <>
      <header
        className={`fixed top-0 left-0 right-0 z-40 transition-all duration-300 ${
          scrolled
            ? 'bg-graphite-950/80 backdrop-blur-md border-b border-white/5'
            : 'bg-transparent'
        }`}
      >
        <nav className="mx-auto flex h-16 max-w-7xl items-center justify-between px-3 sm:px-6 lg:px-8">
          {/* Logo */}
          <button
            onClick={() => handleNavigate('home')}
            className="font-display text-xl font-bold tracking-tight text-white hover:text-yume-300 transition-colors"
          >
            No<span className="text-yume-400">Yume</span>
          </button>

          {/* Desktop nav — pill group with animated underline */}
          <div className="hidden md:flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.03] px-2 py-1">
            {navItems.map((item) => {
                const Icon = icons[item.route];
                const active = isActive(item.route);
                return (
                  <button
                    key={item.route}
                    onClick={() => handleNavigate(item.route)}
                    className={`group relative flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-sm font-medium transition-all duration-200 ${
                      active
                        ? 'text-white bg-yume-500/15'
                        : 'text-graphite-300 hover:text-white hover:bg-white/5'
                    }`}
                  >
                    <Icon
                      size={15}
                      className={`transition-colors ${active ? 'text-yume-300' : 'text-graphite-500 group-hover:text-yume-300'}`}
                    />
                    {item.label}
                    <span
                      aria-hidden
                      className={`absolute left-3 right-3 -bottom-[5px] h-0.5 rounded-full bg-yume-400 origin-center transition-transform duration-200 ${
                        active ? 'scale-x-100' : 'scale-x-0'
                      }`}
                    />
                  </button>
                );
              })}
            </div>

          {/* Right actions */}
          <div className="flex items-center gap-1 sm:gap-2">
            {/* Баланс виден и на телефоне: это вход в пополнение и покупку */}
            <YumeBadge />
            <AdultModeToggle />

            {/* Настройки */}
            <button
              onClick={() => {
                navigate('settings');
                setMobileOpen(false);
              }}
              className={`p-2 sm:p-2.5 rounded-lg border transition-all duration-200 ${
                route === 'settings'
                  ? 'border-yume-400/40 text-yume-200 bg-yume-500/10'
                  : 'border-white/10 text-graphite-300 hover:text-white hover:border-white/20 hover:bg-white/5'
              }`}
              aria-label={t.settings.title}
              title={t.settings.title}
            >
              <SettingsIcon size={18} />
            </button>

            {/* Language switcher */}
            <div className="hidden md:flex items-center rounded-lg border border-white/10 overflow-hidden">
                <button
                  onClick={() => setLang('en')}
                  className={`px-2.5 py-1.5 text-xs font-semibold transition-all ${
                    lang === 'en'
                      ? 'bg-yume-500/20 text-yume-200'
                      : 'text-graphite-400 hover:text-white'
                  }`}
                >
                  EN
                </button>
                <button
                  onClick={() => setLang('ru')}
                  className={`px-2.5 py-1.5 text-xs font-semibold transition-all ${
                    lang === 'ru'
                      ? 'bg-yume-500/20 text-yume-200'
                      : 'text-graphite-400 hover:text-white'
                  }`}
                >
                  RU
                </button>
              </div>

            <button
              onClick={onOpenAppearance}
                className="p-2 sm:p-2.5 rounded-lg border border-white/10 text-graphite-300 hover:text-white hover:border-white/20 hover:bg-white/5 transition-all duration-200 active:scale-95"
                aria-label={t.appearance.title}
              >                <Palette size={18} />
              </button>

            <button
              onClick={() => setMobileOpen(!mobileOpen)}
              className="p-2 sm:p-2.5 md:hidden rounded-lg border border-white/10 text-graphite-300 hover:text-white transition-colors"
              aria-label="Menu"
            >
              {mobileOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </nav>
      </header>

      {/* Mobile menu — через портал в body: backdrop-blur у header создаёт
          containing block для fixed, иначе меню обрезается по навбару */}
      {mobileOpen && createPortal(
        <div
          className="fixed inset-0 z-30 md:hidden bg-graphite-950/95 backdrop-blur-md pt-16 animate-fade-in"
          onClick={() => setMobileOpen(false)}
        >
          <div
            className="flex flex-col gap-1.5 p-6"
            onClick={(e) => e.stopPropagation()}
          >
            {navItems.map((item) => {
              const Icon = icons[item.route];
              const active = isActive(item.route);
              return (
                <button
                  key={item.route}
                  onClick={() => handleNavigate(item.route)}
                  className={`flex items-center gap-3 px-5 py-3.5 rounded-xl text-base font-medium text-left transition-all duration-200 ${
                    active
                      ? 'text-white bg-yume-500/15 border border-yume-500/30'
                      : 'text-graphite-300 hover:text-white hover:bg-white/5 border border-transparent'
                  }`}
                >
                  <Icon size={18} className={active ? 'text-yume-300' : 'text-graphite-500'} />
                  {item.label}
                </button>
              );
            })}
            {/* Mobile language switcher */}
            <div className="flex items-center gap-3 px-5 py-3 mt-2">
              <YumeBadge />
              <div className="ml-auto flex items-center rounded-lg border border-white/10 overflow-hidden">
                <button
                  onClick={() => setLang('en')}
                  className={`px-4 py-2 text-sm font-semibold transition-all ${
                    lang === 'en'
                      ? 'bg-yume-500/20 text-yume-200'
                      : 'text-graphite-400'
                  }`}
                >
                  EN
                </button>
                <button
                  onClick={() => setLang('ru')}
                  className={`px-4 py-2 text-sm font-semibold transition-all ${
                    lang === 'ru'
                      ? 'bg-yume-500/20 text-yume-200'
                      : 'text-graphite-400'
                  }`}
                >
                  RU
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
