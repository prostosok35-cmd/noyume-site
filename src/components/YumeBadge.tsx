import { useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { useYume } from '@/context/YumeContext';
import { useLang } from '@/context/LanguageContext';
import { formatY } from '@/constants/economy';
import YumePanel from './YumePanel';

/** Бейдж баланса (ТЗ Т-1). Клик открывает вкладку токенов (бонус/история).
 *  Жёлтая точка — награда доступна и её ещё не забрали сегодня. */
export default function YumeBadge() {
  const { balance, chat, claim } = useYume();
  const { t } = useLang();
  const [panelOpen, setPanelOpen] = useState(false);

  return (
    <>
      <button
        onClick={() => setPanelOpen(true)}
        className="relative flex items-center gap-1 sm:gap-1.5 rounded-lg border border-white/10 px-2 sm:px-2.5 py-1.5 text-yume-200 text-[11px] sm:text-xs font-semibold transition-all hover:border-white/25 hover:text-white active:scale-95"
        title={`${t.yume.balanceTitle} · ${t.yume.chatBudgetTitle(chat.costLeft, chat.costTotal)}`}
        aria-label={t.yume.balanceTitle}
      >
        <span className="text-yume-400" aria-hidden>
          ◆
        </span>
        <span>{formatY(balance)}</span>
        <span className="hidden text-graphite-500 sm:inline" aria-hidden>
          ·
        </span>
        <MessageCircle size={12} className="text-sky-300" aria-hidden />
        <span className="text-graphite-300">{t.chat.kopecksShort(chat.costLeft)}</span>
        {claim.ready && (
          <span
            className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-yume-400 ring-2 ring-graphite-900"
            aria-hidden
          />
        )}
      </button>

      <YumePanel open={panelOpen} onClose={() => setPanelOpen(false)} />
    </>
  );
}
