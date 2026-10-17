import { useState, useEffect, useCallback } from 'react';
import { Lock, LogOut, Globe2, Users, Image, Package, ArrowLeft, Wand2, KeyRound, MessageCircle, Boxes, Home } from 'lucide-react';
import { useRouter } from '@/router/Router';
import {
  getAdminPassword,
  setAdminPassword,
  clearAdminPassword,
  adminApi,
  type WorldRow,
  type CharacterRow,
} from '@/utils/admin';
import WorldsSection from '@/components/admin/WorldsSection';
import CharactersSection from '@/components/admin/CharactersSection';
import ImagesSection from '@/components/admin/ImagesSection';
import ProductsSection from '@/components/admin/ProductsSection';
import AiAssistantSection from '@/components/admin/AiAssistantSection';
import AiProviderSection from '@/components/admin/AiProviderSection';
import ChatCharactersSection from '@/components/admin/ChatCharactersSection';
import AiModelsSection from '@/components/admin/AiModelsSection';

type Section = 'worlds' | 'characters' | 'images' | 'products' | 'assistant' | 'ai' | 'chat' | 'models';

export default function Admin() {
  const [password, setPassword] = useState('');
  const [authed, setAuthed] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [section, setSection] = useState<Section>('worlds');
  const [selectedWorld, setSelectedWorld] = useState<WorldRow | null>(null);
  const [selectedCharacter, setSelectedCharacter] = useState<CharacterRow | null>(null);
  const [worlds, setWorlds] = useState<WorldRow[]>([]);

  useEffect(() => {
    const stored = getAdminPassword();
    if (stored) {
      setAuthed(true);
    }
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthLoading(true);
    setAuthError('');
    try {
      setAdminPassword(password);
      const result = await adminApi.list('worlds');
      if (Array.isArray(result)) {
        setWorlds(result as unknown as WorldRow[]);
        setAuthed(true);
      }
    } catch {
      setAuthError('Invalid admin password');
      clearAdminPassword();
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = () => {
    clearAdminPassword();
    setAuthed(false);
    setPassword('');
    setSelectedWorld(null);
    setSelectedCharacter(null);
  };

  const refreshWorlds = useCallback(async () => {
    const data = await adminApi.list('worlds');
    setWorlds(data as unknown as WorldRow[]);
  }, []);

  /**
   * Дверь админки скрыта (после хуков — по правилам React): панель
   * открывается только на #/admin?key=<VITE_ADMIN_ROUTE_KEY>, дефолт
   * 'noyume-admin'. Без ключа посетитель видит обычную 404: ни логина,
   * ни признаков панели на публичном сайте.
   */
  const { params, navigate } = useRouter();
  const routeKey = (import.meta.env.VITE_ADMIN_ROUTE_KEY as string | undefined) ?? 'noyume-admin';
  if (params.key !== routeKey) {
    return (
      <div className="relative z-10 px-4 pt-32 pb-16 max-w-md mx-auto text-center">
        <h1 className="font-display text-4xl font-bold text-white">404</h1>
        <p className="mt-2 text-graphite-400">Страница не найдена.</p>
        <button onClick={() => navigate('home')} className="btn-outline mt-6">
          <Home size={16} />
          На главную
        </button>
      </div>
    );
  }

  if (!authed) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4 pt-16">
        <div className="w-full max-w-sm">
          <div className="card p-8">
            <div className="flex items-center justify-center mb-6">
              <div className="w-14 h-14 rounded-2xl bg-yume-500/20 flex items-center justify-center">
                <Lock size={28} className="text-yume-300" />
              </div>
            </div>
            <h1 className="font-display text-xl font-bold text-white text-center mb-2">
              Admin Access
            </h1>
            <p className="text-sm text-graphite-400 text-center mb-6">
              Enter the admin password to manage the catalog
            </p>
            <form onSubmit={handleLogin} className="space-y-4">
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Admin password"
                className="w-full px-4 py-3 rounded-xl bg-graphite-900 border border-white/10 text-white placeholder-graphite-500 focus:outline-none focus:border-yume-400/60 transition-colors"
                autoFocus
              />
              {authError && (
                <p className="text-sm text-red-400 text-center">{authError}</p>
              )}
              <button
                type="submit"
                disabled={authLoading || !password}
                className="btn-primary w-full disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {authLoading ? 'Checking...' : 'Enter Admin'}
              </button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  const contentItems: { id: Section; label: string; icon: typeof Globe2 }[] = [
    { id: 'worlds', label: 'Worlds', icon: Globe2 },
    { id: 'characters', label: 'Characters', icon: Users },
    { id: 'images', label: 'Images', icon: Image },
    { id: 'products', label: 'Products', icon: Package },
  ];
  const aiItems: { id: Section; label: string; icon: typeof Globe2 }[] = [
    { id: 'chat', label: 'Chat Characters', icon: MessageCircle },
    { id: 'models', label: 'AI Models', icon: Boxes },
    { id: 'assistant', label: 'AI Assistant', icon: Wand2 },
    { id: 'ai', label: 'AI Provider', icon: KeyRound },
  ];

  const renderNavGroup = (
    title: string,
    items: { id: Section; label: string; icon: typeof Globe2 }[],
  ) => (
    <>
      <span className="text-[10px] uppercase tracking-wider text-graphite-600 font-bold px-1">
        {title}
      </span>
      {items.map((item) => {
        const Icon = item.icon;
        const disabled =
          (item.id === 'characters' && !selectedWorld) ||
          (item.id === 'images' && !selectedCharacter) ||
          (item.id === 'products' && !selectedCharacter);
        return (
          <button
            key={item.id}
            onClick={() => !disabled && setSection(item.id)}
            disabled={disabled}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium transition-all whitespace-nowrap ${
              section === item.id
                ? 'bg-yume-500/20 text-yume-100 border border-yume-400/40'
                : disabled
                ? 'text-graphite-600 border border-white/5 cursor-not-allowed'
                : 'text-graphite-300 hover:text-white hover:bg-white/5 border border-white/10'
            }`}
          >
            <Icon size={16} />
            {item.label}
          </button>
        );
      })}
    </>
  );

  return (
    <div className="min-h-screen pt-16 pb-20">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <h1 className="font-display text-2xl font-bold text-white">Admin Panel</h1>
          <button
            onClick={handleLogout}
            className="flex items-center gap-2 px-4 py-2 rounded-lg border border-white/10 text-graphite-300 hover:text-white hover:border-white/20 transition-all text-sm"
          >
            <LogOut size={16} />
            Logout
          </button>
        </div>

        {/* Breadcrumb */}
        <div className="flex items-center gap-2 mb-6 flex-wrap text-sm">
          <span className="text-graphite-500">Catalog</span>
          {selectedWorld && (
            <>
              <span className="text-graphite-600">/</span>
              <button
                onClick={() => {
                  setSelectedWorld(null);
                  setSelectedCharacter(null);
                  setSection('worlds');
                }}
                className="text-yume-300 hover:text-yume-200"
              >
                {selectedWorld.name}
              </button>
            </>
          )}
          {selectedCharacter && (
            <>
              <span className="text-graphite-600">/</span>
              <span className="text-white">{selectedCharacter.name}</span>
            </>
          )}
        </div>

        {/* Navigation: Контент | AI */}
        <div className="flex gap-2 mb-2 overflow-x-auto scrollbar-hide items-center flex-wrap">
          {renderNavGroup('Контент', contentItems)}
        </div>
        <div className="flex gap-2 mb-4 overflow-x-auto scrollbar-hide items-center flex-wrap">
          {renderNavGroup('AI', aiItems)}
        </div>

        {/* Back navigation */}
        {section !== 'worlds' && section !== 'assistant' && section !== 'ai' && section !== 'chat' && section !== 'models' && (
          <button
            onClick={() => {
              if (section === 'characters') {
                setSelectedWorld(null);
                setSection('worlds');
              } else if (section === 'images' || section === 'products') {
                setSection('characters');
              }
            }}
            className="flex items-center gap-2 text-sm text-graphite-400 hover:text-white transition-colors mb-4"
          >
            <ArrowLeft size={16} />
            Back to {section === 'characters' ? 'Worlds' : 'Characters'}
          </button>
        )}

        {/* Content */}
        <div className="card p-6">
          {section === 'assistant' ? (
            <AiAssistantSection worlds={worlds} onApplied={refreshWorlds} />
          ) : section === 'ai' ? (
            <AiProviderSection />
          ) : section === 'chat' ? (
            <ChatCharactersSection />
          ) : section === 'models' ? (
            <AiModelsSection />
          ) : (
            <>
              {section === 'worlds' && (
            <WorldsSection
              worlds={worlds}
              onRefresh={refreshWorlds}
              onSelectWorld={(w) => {
                setSelectedWorld(w);
                setSection('characters');
              }}
            />
          )}
          {section === 'characters' && selectedWorld && (
            <CharactersSection
              world={selectedWorld}
              onSelectCharacter={(c) => {
                setSelectedCharacter(c);
                setSection('images');
              }}
            />
          )}
          {section === 'images' && selectedCharacter && (
            <ImagesSection character={selectedCharacter} />
          )}
          {section === 'products' && selectedCharacter && (
            <ProductsSection character={selectedCharacter} />
          )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
