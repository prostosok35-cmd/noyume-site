import { WifiOff, RefreshCw, Loader2 } from 'lucide-react';
import { useCatalog } from '@/context/CatalogContext';
import { useLang } from '@/context/LanguageContext';

/**
 * Экран «нет связи». Раньше при недоступном сервере данных оставался пустой
 * тёмный экран с полоской загрузки — по нему нельзя было понять, что случилось
 * и что делать. Показываем этот экран только когда загружать нечего; если
 * данные уже есть, сайт продолжает работать на них.
 */
export default function ConnectionScreen() {
  const { characters, packs, artworks, error, errorKind, loading, reload } = useCatalog();
  const { t } = useLang();

  const hasData = characters.length > 0 || packs.length > 0 || artworks.length > 0;
  if (!error || hasData) return null;

  const hint =
    errorKind === 'offline'
      ? t.connection.offlineHint
      : errorKind === 'timeout'
        ? t.connection.timeoutHint
        : t.connection.networkHint;

  return (
    <div className="fixed inset-0 z-[90] overflow-y-auto bg-graphite-950">
      <div className="flex min-h-full items-center justify-center px-4 py-10">
        <div role="alert" className="w-full max-w-md text-center">
          <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-white/10 bg-graphite-800/70">
            <WifiOff size={28} className="text-yume-300" />
          </div>
          <p className="mb-2 text-xs uppercase tracking-[0.2em] text-graphite-500">NoYume</p>
          <h1 className="font-display text-2xl font-bold text-white">{t.connection.title}</h1>
          <p className="mt-3 text-sm leading-relaxed text-graphite-300">{t.connection.body}</p>
          <p className="mt-2 text-xs leading-relaxed text-graphite-500">{hint}</p>
          <button
            onClick={reload}
            disabled={loading}
            className="btn-primary mt-6 min-w-[180px] disabled:opacity-60 disabled:pointer-events-none"
          >
            {loading ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
            {loading ? t.connection.retrying : t.connection.retry}
          </button>
        </div>
      </div>
    </div>
  );
}
