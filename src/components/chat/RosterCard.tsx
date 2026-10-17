import { MessageCircle, Lock } from 'lucide-react';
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
  onView,
}: {
  c: ChatCharacterRow;
  locked: boolean;
  onView: (c: ChatCharacterRow) => void;
}) {
  const { t } = useLang();
  return (
    <button
      onClick={() => onView(c)}
      className="card card-hover text-left w-full overflow-hidden"
    >
      <div className="h-44 w-full bg-graphite-900 border-b border-white/5">
        <SmartImage
          src={c.avatar_url ?? ''}
          alt={c.name}
          fallbackLabel={c.name}
          className="w-full h-full object-cover"
        />
      </div>
      <div className="p-4">
        <div className="flex items-center gap-2">
          <h3 className="font-semibold text-white truncate">{c.name}</h3>
          {c.category === 'adult' && <AdultBadge />}
        </div>
        {c.tagline && <p className="text-sm text-yume-200/80 mt-0.5 truncate">{c.tagline}</p>}
        {c.description && <p className="text-sm text-graphite-400 mt-2 line-clamp-2">{c.description}</p>}
        <div className="mt-3 flex items-center justify-between">
          <span className="text-xs text-yume-300">{t.chat.viewProfile}</span>
          {locked && (
            <span className="inline-flex items-center gap-1 text-xs text-red-300" title={t.chat.locked}>
              <Lock size={12} />
              18+
            </span>
          )}
        </div>
      </div>
    </button>
  );
}

/** Empty-state ленты (нет персонажей / фильтр пуст). */
export function RosterEmpty({ text }: { text: string }) {
  return (
    <div className="card p-10 text-center">
      <MessageCircle size={26} className="mx-auto mb-3 text-graphite-500" />
      <p className="text-sm text-graphite-400">{text}</p>
    </div>
  );
}
