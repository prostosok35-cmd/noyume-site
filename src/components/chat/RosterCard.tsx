import { MessageCircle, Lock, RefreshCw } from 'lucide-react';
import SmartImage from '@/components/SmartImage';
import type { ChatCharacterRow } from '@/utils/admin';
import { useLang } from '@/context/LanguageContext';

/** Бейдж 18+ — единый вид во всей вкладке. */
export function AdultBadge() {
  return (
    <span className="rounded px-1.5 py-0.5 text-[10px] font-bold bg-red-500/80 text-white">
      18+
    </span>
  );
}

/**
 * Карточка ленты: обложка + имя + tagline + первые строки описания.
 * Клик ведёт в профиль персонажа, а не сразу в диалог.
 */
export function RosterCard({
  c,
  locked,
  hasConversation,
  onView,
}: {
  c: ChatCharacterRow;
  locked: boolean;
  /** У этого персонажа уже есть сохранённый диалог. */
  hasConversation?: boolean;
  onView: (c: ChatCharacterRow) => void;
}) {
  const { t } = useLang();
  return (
    <button
      onClick={() => onView(c)}
      className="group card card-hover text-left w-full overflow-hidden"
    >
      <div className="relative h-44 w-full bg-graphite-900 border-b border-white/5 overflow-hidden">
        <SmartImage
          src={c.avatar_url ?? ''}
          alt={c.name}
          fallbackLabel={c.name}
          className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
        />
        {/* Мягкая подложка под текст при наведении — карточка «оживает». */}
        <div className="absolute inset-0 bg-gradient-to-t from-graphite-950/70 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
      </div>
      <div className="p-4">
        <div className="flex items-center gap-2">
          <h3 className="font-semibold text-white truncate">{c.name}</h3>
          {c.category === 'adult' && <AdultBadge />}
        </div>
        {c.tagline && <p className="text-sm text-yume-200/80 mt-0.5 truncate">{c.tagline}</p>}
        {c.description && <p className="text-sm text-graphite-400 mt-2 line-clamp-2">{c.description}</p>}
        <div className="mt-3 flex items-center justify-between">
          <span className="text-xs text-yume-300 transition-transform duration-200 group-hover:translate-x-0.5">
            {hasConversation ? t.chat.continueChat : t.chat.viewProfile}
          </span>
          <span className="flex items-center gap-2">
            {hasConversation && (
              <span
                className="inline-flex items-center gap-1 text-[11px] text-graphite-400"
                title={t.chat.continueChat}
              >
                <RefreshCw size={12} />
                {t.chat.continueShort}
              </span>
            )}
            {locked && (
              <span className="inline-flex items-center gap-1 text-xs text-red-300" title={t.chat.locked}>
                <Lock size={12} />
                18+
              </span>
            )}
          </span>
        </div>
      </div>
    </button>
  );
}

/** Empty-state ленты: нет персонажей / фильтр пуст / ошибка+retry (AnyChars). */
export function RosterEmpty({
  text,
  icon,
  action,
}: {
  text: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="card p-10 text-center">
      <div className="mx-auto mb-3 flex justify-center">
        {icon ?? <MessageCircle size={26} className="text-graphite-500" />}
      </div>
      <p className="text-sm text-graphite-400">{text}</p>
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

/** Скелетон-карточка: заготовка, пока данные в пути (AnyChars 24.09:
 * «видны заготовки карточек, потом карточки мягко появляются по очереди»).
 * Анимация — чистый CSS, глушится reduced-motion. */
export function RosterSkeleton() {
  return (
    <div className="card overflow-hidden" aria-hidden="true">
      <div className="aspect-[16/10] skeleton-pulse" />
      <div className="p-4">
        <div className="h-4 w-1/2 rounded skeleton-pulse" />
        <div className="h-3 w-3/4 rounded mt-2 skeleton-pulse" />
        <div className="h-3 w-2/3 rounded mt-2 skeleton-pulse" />
      </div>
    </div>
  );
}

/** Сетка из скелетонов на время загрузки ростера. */
export function RosterSkeletonGrid({ count = 4 }: { count?: number }) {
  return (
    <div className="grid sm:grid-cols-2 gap-4">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} style={{ animationDelay: `${i * 120}ms` }}>
          <RosterSkeleton />
        </div>
      ))}
    </div>
  );
}
