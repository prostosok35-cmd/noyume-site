import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';

type Route =
  | 'home'
  | 'animeart'
  | 'artwork-detail'
  | 'packs'
  | 'world'
  | 'character'
  | 'pack-detail'
  | 'generate'
  | 'edit'
  | 'chat'
  | 'subscription'
  | 'game'
  | 'settings'
  | 'projects'
  | 'support'
  | 'admin';

interface RouterContextValue {
  route: Route;
  params: Record<string, string>;
  navigate: (route: Route, params?: Record<string, string>) => void;
}

const RouterContext = createContext<RouterContextValue | null>(null);

function parseHash(): { route: Route; params: Record<string, string> } {
  const hash = window.location.hash.slice(1) || '/';
  const [path, query] = hash.split('?');
  const segments = path.split('/').filter(Boolean);
  const params: Record<string, string> = {};

  if (query) {
    new URLSearchParams(query).forEach((v, k) => (params[k] = v));
  }

  if (segments.length === 0) return { route: 'home', params };
  if (segments[0] === 'animeart') {
    if (segments[1]) return { route: 'artwork-detail', params: { ...params, id: segments[1] } };
    return { route: 'animeart', params };
  }
  if (segments[0] === 'packs') {
    if (segments[1]) return { route: 'pack-detail', params: { ...params, id: segments[1] } };
    return { route: 'packs', params };
  }
  if (segments[0] === 'world' && segments[1]) {
    return { route: 'world', params: { worldId: segments[1] } };
  }
  if (segments[0] === 'character' && segments[1]) {
    return { route: 'character', params: { characterId: segments[1] } };
  }
  if (segments[0] === 'generate') return { route: 'generate', params };
  if (segments[0] === 'edit') return { route: 'edit', params };
  if (segments[0] === 'chat') return { route: 'chat', params };
  if (segments[0] === 'subscription') return { route: 'subscription', params };
  if (segments[0] === 'game') return { route: 'game', params };
  if (segments[0] === 'projects') return { route: 'projects', params };
  if (segments[0] === 'support') return { route: 'support', params };
  if (segments[0] === 'settings') return { route: 'settings', params };
  if (segments[0] === 'admin') return { route: 'admin', params };
  return { route: 'home', params };
}

export function RouterProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState(() => parseHash());

  useEffect(() => {
    const onHashChange = () => {
      setState(parseHash());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navigate = (route: Route, params: Record<string, string> = {}) => {
    let path = route === 'home' ? '/' : `/${route}`;
    if (route === 'pack-detail' && params.id) {
      path = `/packs/${params.id}`;
      // Deep-link the pack page straight into its checkout dialog.
      if (params.buy === '1') path += '?buy=1';
    }
    if (route === 'artwork-detail' && params.id) path = `/animeart/${params.id}`;
    if (route === 'generate' && params.model) path = `/generate?model=${params.model}`;
    if (route === 'world' && params.worldId) path = `/world/${params.worldId}`;
    if (route === 'character' && params.characterId) path = `/character/${params.characterId}`;
    window.location.hash = path;
  };

  return (
    <RouterContext.Provider value={{ ...state, navigate }}>
      {children}
    </RouterContext.Provider>
  );
}

export function useRouter() {
  const ctx = useContext(RouterContext);
  if (!ctx) throw new Error('useRouter must be used within RouterProvider');
  return ctx;
}
