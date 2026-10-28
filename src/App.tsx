import { useState, useEffect } from 'react';
import { AppearanceProvider } from '@/context/AppearanceContext';
import { LanguageProvider } from '@/context/LanguageContext';
import { YumeProvider } from '@/context/YumeContext';
import { AdultModeProvider } from '@/context/AdultModeContext';
import { CatalogProvider } from '@/context/CatalogContext';
import { RouterProvider, useRouter } from '@/router/Router';
import Background from '@/components/Background';
import ErrorBoundary from '@/components/ErrorBoundary';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import AppearancePanel from '@/components/AppearancePanel';
import { useReveal } from '@/hooks/useReveal';
import Home from '@/pages/Home';
import AnimeArt from '@/pages/AnimeArt';
import Packs from '@/pages/Packs';
import PackDetail from '@/pages/PackDetail';
import WorldPage from '@/pages/WorldPage';
import CharacterPage from '@/pages/CharacterPage';
import ArtworkDetail from '@/pages/ArtworkDetail';
import Projects from '@/pages/Projects';
import Support from '@/pages/Support';
import Admin from '@/pages/Admin';
import Generate from '@/pages/Generate';
import Chat from '@/pages/Chat';
import Game from '@/pages/Game';
import Settings from '@/pages/Settings';

function AppContent() {
  const { route, params } = useRouter();
  const [appearanceOpen, setAppearanceOpen] = useState(false);

  useReveal();

  useEffect(() => {
    const timer = setTimeout(() => {
      const elements = document.querySelectorAll('.reveal:not(.is-visible)');
      elements.forEach((el) => {
        const observer = new IntersectionObserver(
          (entries) => {
            entries.forEach((entry) => {
              if (entry.isIntersecting) {
                entry.target.classList.add('is-visible');
                observer.unobserve(entry.target);
              }
            });
          },
          { threshold: 0.1, rootMargin: '0px 0px -50px 0px' }
        );
        observer.observe(el);
      });
    }, 50);
    return () => clearTimeout(timer);
  }, [route]);

  const renderPage = () => {
    switch (route) {
      case 'home':
        return <Home />;
      case 'animeart':
        return <AnimeArt />;
      case 'artwork-detail':
        return <ArtworkDetail artworkId={params.id} />;
      case 'packs':
        return <Packs />;
      case 'pack-detail':
        return <PackDetail packId={params.id} />;
      case 'generate':
        return <Generate />;
      case 'chat':
        return <Chat />;
      case 'game':
        return <Game />;
      case 'settings':
        return <Settings />;
      case 'world':
        return <WorldPage worldId={params.worldId} />;
      case 'character':
        return <CharacterPage characterId={params.characterId} />;
      case 'projects':
        return <Projects />;
      case 'support':
        return <Support />;
      case 'admin':
        return <Admin />;
      default:
        return <Home />;
    }
  };

  return (
    <>
      <Background />
      <Navbar onOpenAppearance={() => setAppearanceOpen(true)} />
      <main className="relative z-10 min-h-screen">
        {/* Ошибка страницы не должна гасить весь сайт в чёрный экран. */}
        <ErrorBoundary key={route}>{renderPage()}</ErrorBoundary>
      </main>
      <Footer />
      <AppearancePanel
        open={appearanceOpen}
        onClose={() => setAppearanceOpen(false)}
      />
    </>
  );
}

function App() {
  return (
    <AppearanceProvider>
      <LanguageProvider>
        <YumeProvider>
          <AdultModeProvider>
            <CatalogProvider>
              <RouterProvider>
                <AppContent />
              </RouterProvider>
            </CatalogProvider>
          </AdultModeProvider>
        </YumeProvider>
      </LanguageProvider>
    </AppearanceProvider>
  );
}

export default App;
