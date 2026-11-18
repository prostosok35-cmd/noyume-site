import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Coins, MessageCircle, ArrowRight } from 'lucide-react';
import { useRouter } from '@/router/Router';
import { useYume } from '@/context/YumeContext';
import { useLang } from '@/context/LanguageContext';
import { baseChatMessages } from '@/services/aiModels';
import {
  GEN_Y_PACKS,
  PLANS,
  PLAN_ORDER,
  packPriceFor,
  pricePerYFor,
} from '@/constants/economy';

interface YumePanelProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Вкладка Yume-токенов, открывается кликом по бейджу баланса в Navbar.
 * Рендерится через портал в body: компонент живёт внутри <header>, а у того
 * при скролле включается backdrop-blur — backdrop-filter создаёт containing
 * block для position:fixed, и панель обрезалась по высоте навбара.
 * Награда ежедневная: бесплатная картинка 1K на доступной модели и стрик. Суточная
 * квота чата начисляется сама при первом запросе дня и не копится. Тарифы
 * живут на отдельной странице `#/subscription` — здесь только кошелёк,
 * подарок, паки Y генерации и история.
 */
export default function YumePanel({ open, onClose }: YumePanelProps) {
  const { balance, claim, claimBonus, history, plan, chat } = useYume();
  const { t } = useLang();
  const { navigate } = useRouter();
  const [claimNote, setClaimNote] = useState<string | null>(null);

  const claimDaily = async () => {
    if (await claimBonus()) {
      setClaimNote(t.yume.claimSuccess());
    }
  };

  // Потолок заработанных Y по тарифам — это и есть стимул взять тариф выше.
  const capList = PLAN_ORDER.map((id) => PLANS[id].earnedYCap).join(' / ');
  const earnedRoom = Math.max(0, chat.earnedYCap - chat.earnedY);
  const earnedFill = Math.min(
    100,
    Math.round((chat.earnedY / Math.max(1, chat.earnedYCap)) * 100),
  );
  // Ориентир по дешёвой модели: точное число зависит от выбранной модели.
  const baseLeft = baseChatMessages(chat.costLeft);
  const baseTotal = baseChatMessages(chat.costTotal);
  const baseUsed = baseChatMessages(chat.costUsed);

  // Фикс бага «панель обрезается при скролле колесиком»: открытая панель
  // блокирует скролл фона (тело и один общий overflow-lock на window),
  // поэтому подвижный фон не может утащить панель за край экрана.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onWheel = (e: WheelEvent) => {
      // Ролл поверх оверлея снаружи листающего контента = жест закрытия.
      const inPanel = (e.target as HTMLElement).closest('[data-yume-panel]');
      if (!inPanel) {
        onClose();
      }
    };
    window.addEventListener('wheel', onWheel, { passive: true });
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('wheel', onWheel);
    };
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <>
      <div
        className="fixed inset-0 z-50 bg-graphite-950/60 backdrop-blur-sm animate-fade-in"
        onClick={onClose}
      />
      <div
        data-yume-panel
        className="fixed top-0 right-0 bottom-0 z-50 w-full max-w-sm bg-graphite-900/95 backdrop-blur-xl border-l border-white/10 overflow-y-auto overflow-x-hidden animate-fade-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 bg-graphite-900/95 backdrop-blur-xl border-b border-white/5 px-5 py-4 flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold text-white flex items-center gap-2">
            <Coins size={18} className="text-yume-400" />
            {t.yume.panelTitle}
          </h2>
          <button
            onClick={onClose}
            className="p-2 rounded-lg border border-white/10 text-graphite-300 hover:text-white hover:border-white/20 transition-all"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-6">
          {/* Два кошелька: генерация и чат */}
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-2xl border border-yume-400/25 bg-yume-500/10 p-4 text-center">
              <p className="text-[10px] uppercase tracking-wider text-graphite-400 mb-1">
                {t.yume.genBalanceTitle}
              </p>
              <p className="font-display text-2xl font-bold text-white flex items-center justify-center gap-1.5">
                <span className="text-yume-400">◆</span>
                {balance}
                <span className="text-sm text-graphite-500">Y</span>
              </p>
            </div>
            <div className="rounded-2xl border border-sky-400/25 bg-sky-500/10 p-4 text-center">
              <p className="text-[10px] uppercase tracking-wider text-graphite-400 mb-1">
                {t.yume.chatBalanceTitle}
              </p>
              <p className="font-display text-2xl font-bold text-white flex items-center justify-center gap-1.5">
                <MessageCircle size={16} className="text-sky-300" />
                {baseLeft}
                <span className="text-sm text-graphite-500">{t.chat.messagesUnit}</span>
              </p>
              <p className="text-[10px] text-graphite-500 mt-1">
                {chat.balance > 0
                  ? t.yume.chatWallet(chat.balance)
                  : t.yume.chatWeek(baseLeft, baseTotal)}
              </p>
            </div>
          </div>

          {/* Что осталось в чате: суточная квота, купленное, потолок Y */}
          <section>
            <h3 className="text-sm font-semibold text-graphite-200 mb-1">{t.yume.chatTitle}</h3>
            <div className="rounded-xl border border-white/10 bg-graphite-800/40 p-3 space-y-2.5">
              <div>
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="text-graphite-200">
                    {t.yume.chatWeek(baseLeft, baseTotal)}
                  </span>
                  <span className="text-[10px] text-graphite-500">{t.yume.weekEnds}</span>
                </div>
                <p className="text-[10px] text-graphite-500 mt-0.5">
                  {t.yume.chatWeekHint(baseUsed, baseTotal)}
                </p>
              </div>

              <div>
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="text-graphite-200">
                    {chat.earnedY > chat.earnedYCap
                      ? t.yume.chatEarnedOver(chat.earnedY, chat.earnedYCap)
                      : t.yume.chatEarned(chat.earnedY, chat.earnedYCap)}
                  </span>
                </div>
                <div className="mt-1 h-1.5 rounded-full bg-graphite-950 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      chat.yStalled ? 'bg-amber-400' : 'bg-yume-400'
                    }`}
                    style={{ width: `${earnedFill}%` }}
                  />
                </div>
                <p
                  className={`text-[10px] mt-1 ${
                    chat.yStalled ? 'text-amber-300' : 'text-graphite-500'
                  }`}
                >
                  {chat.yStalled
                    ? t.yume.chatEarnedFull(chat.earnedYCap)
                    : t.yume.chatEarnedRoom(earnedRoom)}
                </p>
              </div>

              {chat.balance > 0 && (
                <div>
                  <p className="text-xs text-graphite-200">{t.yume.chatWallet(chat.balance)}</p>
                  <p className="text-[10px] text-graphite-500 mt-0.5">{t.yume.chatWalletHint}</p>
                </div>
              )}

              {chat.boughtY > 0 && (
                <div>
                  <p className="text-xs text-graphite-200">{t.yume.chatBoughtY(chat.boughtY)}</p>
                  <p className="text-[10px] text-graphite-500 mt-0.5">
                    {t.yume.chatBoughtYHint}
                  </p>
                </div>
              )}

              {chat.paid > 0 && (
                <div>
                  <p className="text-xs text-graphite-200">{t.yume.chatPaid(chat.paid)}</p>
                  <p className="text-[10px] text-graphite-500 mt-0.5">{t.yume.chatPaidHint}</p>
                </div>
              )}

              <p className="text-[10px] text-graphite-600 border-t border-white/5 pt-2">
                {t.yume.chatCapHint(capList)}
              </p>
            </div>
          </section>

          {/* Ежедневная награда: бесплатная картинка и бюджет чата */}
          <section>
            <h3 className="text-sm font-semibold text-graphite-200 mb-1">
              {t.yume.packTitle}
            </h3>
            <p className="text-xs text-graphite-500 mb-3">{t.yume.packHint}</p>

            <div className="rounded-xl border border-yume-400/25 bg-yume-500/10 p-4">
              <p className="text-sm font-semibold text-white">
                {claim.claimedToday && claim.imageReady
                  ? t.yume.packImageReady
                  : claim.imageUsed
                    ? t.yume.packImageUsed
                    : t.yume.packLine()}
              </p>
              <p className="text-[11px] text-graphite-400 mt-1">
                {t.yume.packAuto(claim.nextChatY, baseChatMessages(claim.dailyChatKopecks))}
              </p>
              <p className="text-[11px] text-yume-200 mt-2">
                🔥 {claim.claimedToday ? t.yume.streak(claim.streak) : t.yume.streakHint(claim.streak)}
              </p>

              <div className="mt-3">
                {claim.ready ? (
                  <button
                    onClick={() => void claimDaily()}
                    className="w-full px-4 py-2.5 rounded-xl text-sm font-semibold bg-yume-500 text-white hover:bg-yume-400 active:scale-95 transition-all"
                  >
                    {t.yume.claimNow()}
                  </button>
                ) : (
                  <p className="w-full px-4 py-2.5 rounded-xl text-sm font-medium border border-white/10 text-graphite-400 text-center">
                    {claim.claimedToday ? t.yume.claimDone : t.settings.rewardWait()}
                  </p>
                )}
                {claimNote && (
                  <p className="text-[11px] text-emerald-300 mt-2 text-center">{claimNote}</p>
                )}
              </div>
            </div>
          </section>

          {/* Паки — Y генерации. Y чата покупается отдельно на странице подписок. */}
          <section>
            <h3 className="text-sm font-semibold text-graphite-200 mb-1">{t.yPacks.title}</h3>
            <p className="text-xs text-graphite-500 mb-3">{t.yPacks.sub}</p>
            <div className="space-y-2">
              {GEN_Y_PACKS.map((pack) => {
                const price = packPriceFor(pack, plan);
                const perY = pricePerYFor(pack, plan);
                const basePerY = pack.rub / pack.y;
                return (
                  <div
                    key={pack.id}
                    className={`rounded-xl border p-3 flex items-center gap-3 transition-colors ${
                      pack.popular
                        ? 'border-yume-400/40 bg-yume-500/10'
                        : 'border-white/10 bg-graphite-800/40'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-white flex items-center gap-2">
                        {t.yPacks.genComposition(pack.y)}
                        {pack.popular && (
                          <span className="text-[9px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded bg-yume-500/30 text-yume-200">
                            {t.yPacks.best}
                          </span>
                        )}
                      </p>
                      <p className="text-[11px] text-graphite-500">
                        {perY < basePerY && (
                          <span className="line-through mr-1.5">{basePerY.toFixed(1)} ₽</span>
                        )}
                        {t.yPacks.perY(perY.toFixed(1))}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-sm font-semibold text-white whitespace-nowrap">{price} ₽</p>
                      <button
                        disabled
                        title={t.yPacks.soon}
                        className="mt-1 px-3 py-1 rounded-lg text-[11px] font-semibold border border-white/10 text-graphite-500 cursor-not-allowed"
                      >
                        {t.yPacks.buy}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="text-[11px] text-graphite-600 mt-2">{t.yPacks.soon}</p>
          </section>

          {/* Тарифы вынесены на отдельную страницу: панель — только Y. */}
          <section>
            <div className="rounded-xl border border-yume-400/25 bg-yume-500/10 p-4">
              <p className="text-sm font-semibold text-white">{t.plans.title}</p>
              <p className="text-[11px] text-graphite-400 mt-1">{t.plans.sub}</p>
              <button
                onClick={() => {
                  onClose();
                  navigate('subscription');
                }}
                className="mt-3 w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-yume-500 px-3 py-2 text-xs font-semibold text-white hover:bg-yume-400 active:scale-[0.98] transition-all"
              >
                {t.subscriptions.title}
                <ArrowRight size={12} />
              </button>
            </div>
          </section>

          {/* Пополнение (позже) */}
          <p className="text-xs text-graphite-500">{t.settings.topupSoon}</p>

          {/* История */}
          <section>
            <h3 className="text-sm font-semibold text-graphite-200 mb-2">
              {t.settings.history}
            </h3>
            {history.length === 0 ? (
              <p className="text-sm text-graphite-500">{t.settings.emptyHistory}</p>
            ) : (
              <ul className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                {history.slice(0, 20).map((h, i) => (
                  <li
                    key={`${h.at}-${i}`}
                    className="flex items-center justify-between text-sm bg-graphite-800/40 rounded-lg px-3 py-2"
                  >
                    <span className="text-graphite-300 truncate mr-3">{h.reason}</span>
                    <span
                      className={`shrink-0 ${
                        h.amount < 0 ? 'text-green-300' : 'text-red-300'
                      }`}
                    >
                      {h.amount < 0 ? '+' : '−'}
                      {Math.abs(h.amount)} Y
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </>,
    document.body
  );
}

// Эскизы тем — используются в AppearancePanel как цветовое превью каждой темы.
export const THEME_SWATCH: Record<string, string> = {
  modern:
    'radial-gradient(ellipse at 30% 20%, rgba(124,77,255,0.45) 0%, transparent 60%), linear-gradient(180deg, #131318 0%, #0d0d11 100%)',
  'windows-xp': "url('/wallpapers/theme-xp-bliss.svg') center / cover no-repeat",
  y2k: "url('/wallpapers/theme-y2k-chrome.svg') center / cover no-repeat",
  'frutiger-aero':
    'radial-gradient(ellipse at 50% 20%, rgba(160,255,245,0.6) 0%, transparent 60%), linear-gradient(180deg, #00b0e8 0%, #8ee08a 100%)',
};

