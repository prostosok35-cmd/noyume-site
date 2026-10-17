import { useYume } from '@/context/YumeContext';
import { useLang } from '@/context/LanguageContext';

/** Бейдж баланса (ТЗ Т-1). Не интерактивный: покупка токенов — отдельный экран позже. */
export default function YumeBadge() {
  const { balance } = useYume();
  const { t } = useLang();

  return (
    <div
      className="flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-yume-200 text-xs font-semibold"
      title={t.yume.balanceTitle}
    >
      <span className="text-yume-400" aria-hidden>
        ◆
      </span>
      <span>{balance}</span>
      <span className="text-graphite-400">Y</span>
    </div>
  );
}
