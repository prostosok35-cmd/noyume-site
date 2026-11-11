import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Coins } from 'lucide-react';
import { useYume } from '@/context/YumeContext';
import { useLang } from '@/context/LanguageContext';
import {
  CHAT_PACKS,
  PLANS,
  PLAN_ORDER,
  Y_PACKS,
  chatPackPrice,
  packDiscountPercent,
  packPriceFor,
  planPrice,
  pricePerYFor,
  type ChatPack,
  type PlanId,
  type PlanPeriod,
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
 * Награда ежедневная: каждый день человек забирает дневную долю недельного
 * пакета Y (иначе пакет забирался один раз в неделю и не удерживал). Недельная
 * квота сообщений начисляется сама, открывается по дням и сгорает в понедельник;
 * здесь же — покупка пакетов сообщений в запас.
 */
export default function YumePanel({ open, onClose }: YumePanelProps) {
  const { balance, claim, claimBonus, history, plan, setPlan, chat, buyChatMessages } =
    useYume();
  const { t } = useLang();
  const [period, setPeriod] = useState<PlanPeriod>('month');
  const [buyNote, setBuyNote] = useState<string | null>(null);
  const [buyError, setBuyError] = useState<string | null>(null);

  const buyMessages = async (pack: ChatPack) => {
    // Размер и цену пака проверяет сервер по его id — клиентские числа не
    // участвуют, иначе пакет можно было бы «купить» за 1 Y.
    const res = await buyChatMessages(pack.id);
    if (!res.ok) {
      setBuyNote(null);
      setBuyError(
        res.error === 'network' ? t.chat.unknownError : t.yume.chatBuyFailed(res.need),
      );
      return;
    }
    setBuyError(null);
    setBuyNote(t.yume.chatBought(pack.messages));
  };

  // Потолок заработанных Y по тарифам — это и есть стимул взять тариф выше.
  const capList = PLAN_ORDER.map((id) => PLANS[id].earnedYCap).join(' / ');
  const earnedRoom = Math.max(0, chat.earnedYCap - chat.earnedY);
  const earnedFill = Math.min(
    100,
    Math.round((chat.earnedY / Math.max(1, chat.earnedYCap)) * 100),
  );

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
          {/* Баланс */}
          <div className="rounded-2xl border border-yume-400/25 bg-yume-500/10 p-5 text-center">
            <p className="text-xs uppercase tracking-wider text-graphite-400 mb-1">
              {t.yume.balanceTitle}
            </p>
            <p className="font-display text-4xl font-bold text-white flex items-center justify-center gap-2">
              <span className="text-yume-400">◆</span>
              {balance}
              <span className="text-lg text-graphite-500">Y</span>
            </p>
          </div>

          {/* Что осталось в чате: недельная квота, купленное, потолок Y */}
          <section>
            <h3 className="text-sm font-semibold text-graphite-200 mb-1">{t.yume.chatTitle}</h3>
            <div className="rounded-xl border border-white/10 bg-graphite-800/40 p-3 space-y-2.5">
              <div>
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="text-graphite-200">
                    {t.yume.chatWeek(chat.weekLeft, chat.weekTotal)}
                  </span>
                  <span className="text-[10px] text-graphite-500">{t.yume.weekEnds}</span>
                </div>
                <p className="text-[10px] text-graphite-500 mt-0.5">
                  {t.yume.chatWeekHint(chat.weekUnlocked, chat.weekTotal)}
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

          {/* Покупка сообщений: пакеты ложатся в запас и не сгорают */}
          <section>
            <h3 className="text-sm font-semibold text-graphite-200 mb-1">
              {t.yume.chatBuyTitle}
            </h3>
            <p className="text-xs text-graphite-500 mb-3">{t.yume.chatBuySub}</p>
            <div className="grid grid-cols-2 gap-2">
              {CHAT_PACKS.map((pack) => {
                const cost = chatPackPrice(pack, plan);
                const affordable = balance >= cost;
                return (
                  <button
                    key={pack.id}
                    onClick={() => void buyMessages(pack)}
                    disabled={!affordable}
                    title={affordable ? undefined : t.chat.notEnough(cost - balance)}
                    className="px-3 py-2.5 rounded-xl text-xs font-semibold border border-yume-400/30 bg-graphite-800/40 text-yume-100 hover:bg-yume-500/15 active:scale-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    {t.chat.buyPack(pack.messages, cost)}
                  </button>
                );
              })}
            </div>
            {buyNote && <p className="mt-2 text-[11px] text-emerald-300">{buyNote}</p>}
            {buyError && <p className="mt-2 text-[11px] text-red-300">{buyError}</p>}
          </section>

          {/* Недельный пакет: забирается раз в 7 дней */}
          <section>
            <h3 className="text-sm font-semibold text-graphite-200 mb-1">
              {t.yume.packTitle}
            </h3>
            <p className="text-xs text-graphite-500 mb-3">{t.yume.packHint}</p>

            <div className="rounded-xl border border-yume-400/25 bg-yume-500/10 p-4">
              <p className="text-sm font-semibold text-white">
                {t.yume.packLine(claim.dailyY, claim.nextMessages)}
              </p>
              <p className="text-[11px] text-graphite-400 mt-1">{t.yume.packAuto}</p>

              <div className="mt-3">
                {claim.ready ? (
                  <button
                    onClick={() => void claimBonus()}
                    disabled={claim.nextY === 0}
                    className="w-full px-4 py-2.5 rounded-xl text-sm font-semibold bg-yume-500 text-white hover:bg-yume-400 active:scale-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    {claim.nextY > 0 ? t.yume.claimNow(claim.nextY) : t.yume.claimBlocked}
                  </button>
                ) : (
                  <p className="w-full px-4 py-2.5 rounded-xl text-sm font-medium border border-white/10 text-graphite-400 text-center">
                    {t.settings.rewardWait()}
                  </p>
                )}
                {claim.ready && claim.nextY === 0 && (
                  <p className="text-[11px] text-amber-300/90 mt-2 text-center">
                    {t.yume.claimStalled(chat.earnedYCap)}
                  </p>
                )}
              </div>
            </div>
          </section>

          {/* Паки Y — основной способ получить токены: цена за Y падает с объёмом. */}
          <section>
            <h3 className="text-sm font-semibold text-graphite-200 mb-1">{t.yPacks.title}</h3>
            <p className="text-xs text-graphite-500 mb-3">{t.yPacks.sub}</p>
            <div className="space-y-2">
              {Y_PACKS.map((pack) => {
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
                        ◆ {pack.y} Y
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
                        {PLANS[plan].packDiscount > 0 && (
                          <span className="text-yume-300">
                            {' · '}
                            {t.yPacks.discount(packDiscountPercent(plan))}
                          </span>
                        )}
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

          {/* Подписка: пропуск к классу моделей, квота чата и скидка на паки. */}
          <section>
            <h3 className="text-sm font-semibold text-graphite-200 mb-1">{t.plans.title}</h3>
            <p className="text-xs text-graphite-500 mb-3">{t.plans.sub}</p>

            {/* Период: неделя на пробу, месяц выгоднее в день */}
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl border border-white/10 bg-graphite-950/60 mb-2">
              {(['week', 'month'] as PlanPeriod[]).map((p) => (
                <button
                  key={p}
                  onClick={() => setPeriod(p)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all duration-200 ${
                    period === p
                      ? 'bg-yume-500/20 text-white ring-1 ring-yume-400/40'
                      : 'text-graphite-400 hover:text-white'
                  }`}
                >
                  {p === 'week' ? t.plans.periodWeek : t.plans.periodMonth}
                </button>
              ))}
            </div>
            <div className="space-y-2">
              {PLAN_ORDER.map((id: PlanId) => {
                const p = PLANS[id];
                const copy = t.plans.items[id];
                const isCurrent = plan === id;
                return (
                  <div
                    key={id}
                    className={`rounded-xl border p-3 transition-colors ${
                      isCurrent
                        ? 'border-yume-400/60 bg-yume-500/10'
                        : p.highlight
                          ? 'border-yume-400/25 bg-graphite-800/40'
                          : 'border-white/10 bg-graphite-800/40'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-semibold text-white">{copy.name}</span>
                      <span className="text-xs text-graphite-400">
                        {planPrice(id, period) > 0
                          ? t.plans.price(planPrice(id, period), period)
                          : t.plans.freePrice}
                      </span>
                    </div>
                    <p className="text-[11px] text-graphite-500 mb-2">{copy.tagline}</p>
                    <ul className="space-y-0.5">
                      {copy.perks.map((perk) => (
                        <li key={perk} className="text-[11px] text-graphite-300 flex gap-1.5">
                          <span className="text-yume-400">◆</span>
                          {perk}
                        </li>
                      ))}
                    </ul>
                    <button
                      onClick={() => void setPlan(id)}
                      disabled={isCurrent}
                      className={`mt-2.5 w-full px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                        isCurrent
                          ? 'border border-yume-400/40 text-yume-200 cursor-default'
                          : 'bg-yume-500 text-white hover:bg-yume-400 active:scale-[0.98]'
                      }`}
                    >
                      {isCurrent
                        ? p.packDiscount > 0
                          ? `${t.plans.current} · ${t.yPacks.discount(packDiscountPercent(id))}`
                          : t.plans.current
                        : t.plans.activate}
                    </button>
                  </div>
                );
              })}
            </div>
            <p className="text-[11px] text-graphite-600 mt-2">{t.plans.demo}</p>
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
  'windows-xp':
    'radial-gradient(ellipse at 50% 100%, rgba(126,180,84,0.55) 0%, transparent 65%), linear-gradient(180deg, #3a6ea5 0%, #245edb 100%)',
  y2k: 'linear-gradient(135deg, #b8b8ff 0%, palevioletred 35%, #9ff8ef 70%, #ffd6ff 100%)',
  'frutiger-aero':
    'radial-gradient(ellipse at 50% 20%, rgba(160,255,245,0.6) 0%, transparent 60%), linear-gradient(180deg, #00b0e8 0%, #8ee08a 100%)',
};

