import { MessageCircle, Lock, RefreshCw } from 'lucide-react';
import type { ChatCharacterRow } from '@/utils/admin';
import { useLang } from '@/context/LanguageContext';
import { CharacterCover } from './CharacterCover';

/** Бейдж 18+ — единый вид во всей вкладке. */
export function AdultBadge() {
  return (
    <span className="rounded px-1.5 py-0.5 text-[10px] font-bold bg-red-500/80 text-white">
      18+
    </span>
  );
}

/**
 * Карточка ленты: компактная обложка + имя + tagline.
 * Полное описание живёт в профиле — в ленте оно растягивало карточку на
 * весь экран, особенно на телефоне. Клик ведёт в профиль, не в диалог.
 */
export function RosterCard({
  c,
  worldName,
  locked,
  hasConversation,
  onView,
}: {
  c: ChatCharacterRow;
  /** Мир/фандом — Anime, Genshin Impact… Виден прямо на карточке. */
  worldName?: string;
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
      <CharacterCover
        src={c.avatar_url ?? ''}
        alt={c.name}
        fallbackLabel={c.name}
        className="aspect-square w-full border-b border-white/5"
      />
      <div className="p-2.5 sm:p-3">
        <div className="flex min-w-0 items-center gap-1.5">
          <h3 className="min-w-0 flex-1 truncate text-sm font-semibold text-white sm:text-base">
            {c.name}
          </h3>
          {c.category === 'adult' && <AdultBadge />}
        </div>
        {c.tagline && (
          <p className="mt-0.5 truncate text-[11px] text-yume-200/80 sm:text-xs">{c.tagline}</p>
        )}
        {worldName && (
          <span className="mt-1 inline-block max-w-full truncate rounded-full border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-[9px] font-medium text-graphite-300">
            {worldName}
          </span>
        )}
        <div className="mt-2 flex items-center justify-between gap-1.5">
          <span className="truncate text-[11px] text-yume-300 transition-transform duration-200 group-hover:translate-x-0.5 sm:text-xs">
            {hasConversation ? t.chat.continueChat : t.chat.viewProfile}
          </span>
          <span className="flex shrink-0 items-center gap-1.5 text-graphite-400">
            {hasConversation && (
              <span title={t.chat.continueChat} className="inline-flex items-center gap-0.5 text-[10px]">
                <RefreshCw size={11} />
                <span className="hidden sm:inline">{t.chat.continueShort}</span>
              </span>
            )}
            {locked && (
              <span className="text-red-300" title={t.chat.locked}>
                <Lock size={12} />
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
      <div className="aspect-square skeleton-pulse" />
      <div className="p-2.5 sm:p-3">
        <div className="h-3.5 w-1/2 rounded skeleton-pulse" />
        <div className="mt-2 h-2.5 w-3/4 rounded skeleton-pulse" />
      </div>
    </div>
  );
}

/** Сетка из скелетонов на время загрузки ростера. */
export function RosterSkeletonGrid({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} style={{ animationDelay: `${i * 120}ms` }}>
          <RosterSkeleton />
        </div>
      ))}
    </div>
  );
}
