import { useState } from 'react';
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
import ThemeChrome from '@/components/ThemeChrome';
import AgeGate from '@/components/AgeGate';
import ConnectionScreen from '@/components/ConnectionScreen';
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
import PhotoEdit from '@/pages/PhotoEdit';
import Chat from '@/pages/Chat';
import Subscription from '@/pages/Subscription';
import Game from '@/pages/Game';
import Settings from '@/pages/Settings';

function AppContent() {
  const { route, params } = useRouter();
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  // Чат — отдельное погружение: на весь экран, со своей прокруткой и без
  // футера, чтобы под диалогом не выглядывал общий фон сайта.
  const isChat = route === 'chat';

  useReveal();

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
      case 'edit':
        return <PhotoEdit />;
      case 'chat':
        return <Chat />;
      case 'subscription':
        return <Subscription />;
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
      <ConnectionScreen />
      <Background />
      <ThemeChrome onOpenAppearance={() => setAppearanceOpen(true)} />
      <AgeGate />
      <Navbar onOpenAppearance={() => setAppearanceOpen(true)} />
      <main
        className={
          isChat
            ? 'relative z-10 h-[100dvh] overflow-hidden bg-graphite-950'
            : 'relative z-10 min-h-screen'
        }
      >
        {/* Ошибка страницы не должна гасить весь сайт в чёрный экран. */}
        <ErrorBoundary key={route}>{renderPage()}</ErrorBoundary>
      </main>
      {!isChat && <Footer />}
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
