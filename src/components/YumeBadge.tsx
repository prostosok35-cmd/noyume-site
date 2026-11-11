import { useState } from 'react';
import { useYume } from '@/context/YumeContext';
import { useLang } from '@/context/LanguageContext';
import YumePanel from './YumePanel';

/** Бейдж баланса (ТЗ Т-1). Клик открывает вкладку токенов (бонус/история).
 *  Жёлтая точка — награда доступна и её ещё не забрали сегодня. */
export default function YumeBadge() {
  const { balance, claim } = useYume();
  const { t } = useLang();
  const [panelOpen, setPanelOpen] = useState(false);

  return (
    <>
      <button
        onClick={() => setPanelOpen(true)}
        className="relative flex items-center gap-1 sm:gap-1.5 rounded-lg border border-white/10 px-2 sm:px-2.5 py-1.5 text-yume-200 text-[11px] sm:text-xs font-semibold transition-all hover:border-white/25 hover:text-white active:scale-95"
        title={t.yume.balanceTitle}
        aria-label={t.yume.balanceTitle}
      >
        <span className="text-yume-400" aria-hidden>
          ◆
        </span>
        <span>{balance}</span>
        <span className="text-graphite-400">Y</span>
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
