import { useState, type ReactNode } from 'react';
import {
  ArrowRight,
  CalendarClock,
  Check,
  ChevronDown,
  Coins,
  Crown,
  MessageCircle,
  Sparkles,
  Wallet,
} from 'lucide-react';
import { useRouter } from '@/router/Router';
import { useLang } from '@/context/LanguageContext';
import { useYume } from '@/context/YumeContext';
import { getAdminPassword } from '@/utils/admin';
import {
  CHAT_Y_PACKS,
  PLANS,
  PLAN_ORDER,
  dailyChatAllowanceY,
  formatY,
  giftChatCapY,
  subscriptionChatY,
  type PlanId,
  type PlanPeriod,
} from '@/constants/economy';
import { walletAction } from '@/services/wallet';

/** Ориентир по цене реплики: 2K входа + 500 выхода, копейки. */
const MODELS = [
  { ru: 'GLM Flash', en: 'GLM Flash', kopecks: 2 },
  { ru: 'GLM Flash без цензуры', en: 'GLM Flash uncensored', kopecks: 7 },
  { ru: 'DeepSeek V4.1 Flash', en: 'DeepSeek V4.1 Flash', kopecks: 10 },
  { ru: 'Claude Sonnet 5', en: 'Claude Sonnet 5', kopecks: 18 },
  { ru: 'Claude Opus 5', en: 'Claude Opus 5', kopecks: 44 },
  { ru: 'Gemini 3.1 Pro', en: 'Gemini 3.1 Pro', kopecks: 83 },
] as const;

function SectionTitle({
  icon,
  title,
  sub,
}: {
  icon: ReactNode;
  title: string;
  sub?: string;
}) {
  return (
    <div className="mb-5">
      <div className="flex items-center gap-2.5">
        <div className="p-2 rounded-xl bg-yume-500/15 border border-yume-400/20 text-yume-300">
          {icon}
        </div>
        <h2 className="font-display text-xl font-bold text-white">{title}</h2>
      </div>
      {sub && <p className="mt-2 text-sm text-graphite-400 max-w-3xl">{sub}</p>}
    </div>
  );
}

export default function Subscription() {
  const { navigate } = useRouter();
  const { t, lang } = useLang();
  const { plan, setPlan, balance, chatBalance, refresh } = useYume();
  const [period, setPeriod] = useState<PlanPeriod>('month');
  const [notice, setNotice] = useState<string | null>(null);
  const [buying, setBuying] = useState<string | null>(null);
  const [chatNotice, setChatNotice] = useState<string | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);
  const admin = Boolean(getAdminPassword());

  const choose = async (id: PlanId) => {
    const ok = await setPlan(id);
    setNotice(ok ? t.subscriptions.activated : t.subscriptions.activationFailed);
    window.setTimeout(() => setNotice(null), 4000);
  };

  const buyChat = async (pack: (typeof CHAT_Y_PACKS)[number]) => {
    if (buying || balance < pack.costY) return;
    setBuying(pack.id);
    setChatError(null);
    try {
      const res = await walletAction('buy-chat', { pack: pack.id });
      if (res.ok) {
        await refresh();
        setChatNotice(t.subscriptions.chatYBought(res.grantChatY ?? pack.y));
        window.setTimeout(() => setChatNotice(null), 4000);
      } else {
        setChatError(t.subscriptions.chatYFailed);
      }
    } catch (e) {
      setChatError(e instanceof Error ? e.message : t.subscriptions.chatYFailed);
    } finally {
      setBuying(null);
    }
  };

  return (
    <div className="relative z-10 px-4 sm:px-6 lg:px-8 pt-24 pb-16 min-h-screen">
      <div className="max-w-6xl mx-auto space-y-12">
        {/* Hero */}
        <header className="reveal">
          <span className="inline-flex items-center gap-1.5 badge bg-yume-500/15 text-yume-200 border border-yume-400/25">
            <Crown size={12} />
            {t.subscriptions.badge}
          </span>
          <h1 className="mt-4 font-display text-3xl sm:text-4xl md:text-5xl font-extrabold text-white tracking-tight">
            {t.subscriptions.title}
          </h1>
          <p className="mt-3 max-w-3xl text-graphite-300 leading-relaxed">
            {t.subscriptions.sub}
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
            <span className="px-3 py-1.5 rounded-full border border-white/10 bg-white/[0.03] text-graphite-300">
              {t.subscriptions.current}:{' '}
              <strong className="text-white">{t.subscriptions.plans[plan].name}</strong>
            </span>
            <span className="px-3 py-1.5 rounded-full border border-emerald-400/20 bg-emerald-400/10 text-emerald-300">
              {t.subscriptions.demoNote}
            </span>
          </div>

          <div className="mt-5 grid gap-2 sm:grid-cols-3">
            {PLAN_ORDER.map((id) => {
              const dailyY = dailyChatAllowanceY(id);
              const extraY = subscriptionChatY(id);
              return (
                <div
                  key={id}
                  className={`rounded-xl border px-3.5 py-2.5 ${
                    plan === id
                      ? 'border-yume-400/40 bg-yume-500/10'
                      : 'border-white/10 bg-graphite-800/40'
                  }`}
                >
                  <p className="text-[10px] uppercase tracking-wider text-graphite-400">
                    {t.subscriptions.plans[id].name}
                  </p>
                  <p className="mt-0.5 text-sm font-semibold text-white">
                    {t.subscriptions.chatDaily(dailyY)}
                  </p>
                  <p className="text-[10px] text-graphite-400">
                    {t.subscriptions.chatMonthly(dailyY * 30)}
                  </p>
                  <p className="mt-0.5 text-[10px] text-yume-200/80">
                    {id === 'free'
                      ? t.subscriptions.chatGiftFree
                      : t.subscriptions.chatBreakdown(1, extraY)}
                  </p>
                  <p className="mt-0.5 text-[10px] text-graphite-400">
                    {t.subscriptions.giftCapShort(giftChatCapY(id))}
                  </p>
                </div>
              );
            })}
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-graphite-500">
            {t.subscriptions.chatYNote}
          </p>
        </header>

        {/* Plans */}
        <section className="reveal">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-5">
            <h2 className="font-display text-2xl font-bold text-white">
              {t.subscriptions.includes}
            </h2>
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl border border-white/10 bg-graphite-950/60 w-full sm:w-auto">
              {(['week', 'month'] as PlanPeriod[]).map((p) => (
                <button
                  key={p}
                  onClick={() => setPeriod(p)}
                  className={`px-4 py-2 rounded-lg text-xs font-semibold transition-all duration-200 ${
                    period === p
                      ? 'bg-yume-500/20 text-white ring-1 ring-yume-400/40'
                      : 'text-graphite-400 hover:text-white'
                  }`}
                >
                  {p === 'week' ? t.subscriptions.periodWeek : t.subscriptions.periodMonth}
                </button>
              ))}
            </div>
          </div>

          <div className="grid md:grid-cols-3 gap-4">
            {PLAN_ORDER.map((id: PlanId) => {
              const p = PLANS[id];
              const copy = t.subscriptions.plans[id];
              const price = p.prices[period];
              const save =
                period === 'month' ? p.prices.week * 4 - p.prices.month : 0;
              const dailyY = dailyChatAllowanceY(id);
              const monthlyY = dailyY * 30;
              const extraY = subscriptionChatY(id);
              const isCurrent = plan === id;
              return (
                <div
                  key={id}
                  className={`relative rounded-2xl border p-5 flex flex-col transition-colors ${
                    isCurrent
                      ? 'border-yume-400/60 bg-yume-500/10'
                      : p.highlight
                        ? 'border-yume-400/30 bg-graphite-800/50'
                        : 'border-white/10 bg-graphite-800/40'
                  }`}
                >
                  {p.highlight && (
                    <span className="absolute -top-2.5 left-4 px-2 py-0.5 rounded-full bg-yume-500 text-white text-[10px] font-bold uppercase tracking-wide">
                      {t.subscriptions.popular}
                    </span>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
                      {id === 'pro' ? (
                        <Crown size={17} className="text-amber-300" />
                      ) : id === 'yume' ? (
                        <Sparkles size={17} className="text-yume-300" />
                      ) : (
                        <Wallet size={17} className="text-graphite-400" />
                      )}
                      {copy.name}
                    </h3>
                    {isCurrent && (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/10 text-graphite-200">
                        {t.subscriptions.current}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-graphite-400">{copy.tagline}</p>

                  <div className="mt-3 rounded-xl border border-yume-400/20 bg-yume-500/10 px-3 py-2.5">
                    <p className="text-[10px] uppercase tracking-wider text-yume-200/70">
                      {t.subscriptions.chatIncluded}
                    </p>
                    <p className="mt-0.5 font-display text-xl font-bold text-white">
                      {t.subscriptions.chatDaily(dailyY)}
                    </p>
                    <p className="mt-0.5 text-[11px] text-yume-100/80">
                      {t.subscriptions.chatMonthly(monthlyY)}
                    </p>
                    {extraY > 0 && (
                      <p className="mt-1 text-[11px] text-graphite-300">
                        {t.subscriptions.chatBreakdown(1, extraY)}
                      </p>
                    )}
                    <p className="mt-1 text-[11px] text-graphite-400">
                      {t.subscriptions.giftCap(giftChatCapY(id))}
                    </p>
                  </div>

                  <div className="mt-4 flex items-baseline gap-1.5">
                    <span className="font-display text-3xl font-extrabold text-white">
                      {price}
                    </span>
                    <span className="text-sm text-graphite-400">
                      ₽ /{' '}
                      {period === 'month'
                        ? t.subscriptions.periodMonth.toLowerCase()
                        : t.subscriptions.periodWeek.toLowerCase()}
                    </span>
                  </div>
                  {price === 0 && (
                    <p className="text-[11px] text-graphite-500 mt-1">
                      {t.subscriptions.freeForever}
                    </p>
                  )}
                  {save > 0 && (
                    <p className="text-[11px] text-emerald-300 mt-1">
                      {t.subscriptions.monthSave(save)}
                    </p>
                  )}

                  <ul className="mt-4 space-y-2 flex-1">
                    {t.plans.items[id].perks.map((perk) => (
                      <li key={perk} className="text-xs text-graphite-300 flex gap-2">
                        <Check size={14} className="text-yume-400 shrink-0 mt-0.5" />
                        {perk}
                      </li>
                    ))}
                  </ul>

                  <button
                    onClick={() => void choose(id)}
                    disabled={isCurrent || !admin}
                    className={`mt-5 w-full px-4 py-2.5 rounded-xl text-sm font-semibold transition-all ${
                      isCurrent
                        ? 'border border-yume-400/40 text-yume-200 cursor-default'
                        : admin
                          ? 'bg-yume-500 text-white hover:bg-yume-400 active:scale-[0.98]'
                          : 'border border-white/10 text-graphite-500 cursor-not-allowed'
                    }`}
                  >
                    {isCurrent
                      ? t.subscriptions.current
                      : admin
                        ? t.subscriptions.choose
                        : t.subscriptions.soon}
                  </button>
                </div>
              );
            })}
          </div>
          {notice && (
            <p className="mt-3 text-sm text-emerald-300" role="status">
              {notice}
            </p>
          )}
          <p className="mt-3 text-[11px] text-graphite-500">{t.subscriptions.adminOnly}</p>
        </section>

        {/* Chat Y packs: bought separately from the pass */}
        <section className="reveal">
          <SectionTitle
            icon={<Wallet size={18} />}
            title={t.subscriptions.chatYTitle}
            sub={t.subscriptions.chatYText}
          />
          <div className="mb-4 flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-full border border-sky-400/25 bg-sky-500/10 px-3 py-1.5 text-sky-200">
              {t.subscriptions.chatYBalance(chatBalance)}
            </span>
            <span className="rounded-full border border-yume-400/25 bg-yume-500/10 px-3 py-1.5 text-yume-100">
              ◆ {formatY(balance)} Y
            </span>
          </div>
          <div className="grid sm:grid-cols-3 gap-4">
            {CHAT_Y_PACKS.map((pack) => {
              const affordable = balance >= pack.costY;
              const busy = buying === pack.id;
              return (
                <div
                  key={pack.id}
                  className={`relative rounded-2xl border p-5 flex flex-col ${
                    pack.popular
                      ? 'border-yume-400/40 bg-yume-500/10'
                      : 'border-white/10 bg-graphite-800/40'
                  }`}
                >
                  {pack.popular && (
                    <span className="absolute -top-2.5 left-4 rounded-full bg-yume-500 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                      {t.subscriptions.chatYPopular}
                    </span>
                  )}
                  <p className="font-display text-xl font-bold text-white">
                    {t.subscriptions.chatYPack(pack.y)}
                  </p>
                  <p className="mt-1 text-xs text-graphite-400">
                    {t.subscriptions.chatYCost(pack.costY)}
                  </p>
                  <button
                    onClick={() => void buyChat(pack)}
                    disabled={busy || !affordable}
                    className={`mt-4 w-full rounded-xl px-4 py-2.5 text-sm font-semibold transition-all ${
                      affordable
                        ? 'bg-yume-500 text-white hover:bg-yume-400 active:scale-[0.98] disabled:opacity-60'
                        : 'border border-white/10 text-graphite-500 cursor-not-allowed'
                    }`}
                  >
                    {busy ? '…' : t.subscriptions.chatYBuy}
                  </button>
                  {!affordable && (
                    <p className="mt-2 text-[11px] text-amber-300">
                      {t.subscriptions.chatYNeed(pack.costY - balance)}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
          {chatNotice && (
            <p className="mt-3 text-sm text-emerald-300" role="status">{chatNotice}</p>
          )}
          {chatError && (
            <p className="mt-3 text-sm text-red-300" role="alert">{chatError}</p>
          )}
        </section>

        {/* How the budget works */}
        <section className="reveal rounded-2xl border border-white/10 bg-graphite-800/40 p-6">
          <SectionTitle
            icon={<CalendarClock size={18} />}
            title={t.subscriptions.chatTitle}
          />
          <p className="text-sm text-graphite-300 leading-relaxed max-w-4xl">
            {t.subscriptions.chatText}
          </p>
          <div className="mt-4 grid sm:grid-cols-3 gap-3">
            {t.subscriptions.yCards.map((card) => (
              <div key={card.title} className="rounded-xl border border-white/10 bg-graphite-950/40 p-4">
                <p className="text-sm font-semibold text-white">{card.title}</p>
                <p className="mt-1 text-xs text-graphite-400 leading-relaxed">{card.text}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Daily chat Y gift + reply price */}
        <section className="reveal">
          <SectionTitle
            icon={<MessageCircle size={18} />}
            title={t.subscriptions.messagesTitle}
            sub={t.subscriptions.messagesSub}
          />
          <div className="grid sm:grid-cols-3 gap-3">
            {PLAN_ORDER.map((id) => (
              <div
                key={id}
                className={`rounded-2xl border p-5 ${
                  plan === id
                    ? 'border-yume-400/50 bg-yume-500/10'
                    : 'border-white/10 bg-graphite-800/40'
                }`}
              >
                <p className="text-xs uppercase tracking-wider text-graphite-400">
                  {t.subscriptions.plans[id].name}
                </p>
                <p className="mt-2 font-display text-2xl font-bold text-white">
                  {t.subscriptions.chatGiftPerDay(dailyChatAllowanceY(id))}
                </p>
                <p className="mt-1 text-[11px] text-graphite-500">
                  {id === 'free'
                    ? t.subscriptions.chatGiftFree
                    : t.subscriptions.chatGiftBreakdown(1, subscriptionChatY(id))}
                </p>
                <p className="mt-1 text-[11px] text-graphite-500">
                  {t.subscriptions.budgetHint}
                </p>
              </div>
            ))}
          </div>
          <div className="mt-4 rounded-2xl border border-white/10 bg-graphite-800/40 overflow-hidden">
            {MODELS.map((model) => (
              <div
                key={model.en}
                className="flex items-center justify-between gap-3 border-b border-white/5 px-4 py-2.5 text-sm last:border-0"
              >
                <span className="text-graphite-300">{model[lang]}</span>
                <span className="shrink-0 font-semibold text-yume-200">
                  ≈{model.kopecks} {t.chat.kopecksUnit}
                </span>
              </div>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-graphite-500">{t.subscriptions.estimateNote}</p>
        </section>

        {/* Conditions */}
        <section className="reveal">
          <SectionTitle icon={<Coins size={18} />} title={t.subscriptions.conditionsTitle} />
          <ul className="grid sm:grid-cols-2 gap-2.5">
            {t.subscriptions.conditions.map((line) => (
              <li
                key={line}
                className="flex gap-2.5 rounded-xl border border-white/10 bg-graphite-800/40 p-3.5 text-xs text-graphite-300 leading-relaxed"
              >
                <Check size={14} className="text-yume-400 shrink-0 mt-0.5" />
                {line}
              </li>
            ))}
          </ul>
        </section>

        {/* FAQ */}
        <section className="reveal">
          <SectionTitle icon={<MessageCircle size={18} />} title={t.subscriptions.faqTitle} />
          <div className="space-y-2">
            {t.subscriptions.faq.map((item) => (
              <details
                key={item.q}
                className="group rounded-xl border border-white/10 bg-graphite-800/40 open:border-yume-400/25"
              >
                <summary className="cursor-pointer list-none px-4 py-3 flex items-center justify-between gap-3 text-sm font-medium text-white">
                  {item.q}
                  <ChevronDown
                    size={16}
                    className="text-graphite-400 transition-transform group-open:rotate-180 shrink-0"
                  />
                </summary>
                <p className="px-4 pb-4 text-xs text-graphite-400 leading-relaxed">
                  {item.a}
                </p>
              </details>
            ))}
          </div>
        </section>

        {/* CTA */}
        <section className="reveal rounded-2xl border border-yume-400/25 bg-gradient-to-br from-yume-500/15 via-graphite-800/40 to-graphite-900/40 p-6 sm:p-8">
          <h2 className="font-display text-2xl font-bold text-white">
            {t.subscriptions.ctaTitle}
          </h2>
          <p className="mt-2 max-w-2xl text-sm text-graphite-300">
            {t.subscriptions.ctaText}
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <button onClick={() => navigate('chat')} className="btn-primary">
              <MessageCircle size={16} />
              {t.subscriptions.ctaChat}
            </button>
            <button onClick={() => navigate('packs')} className="btn-outline">
              <Coins size={16} />
              {t.subscriptions.ctaPacks}
              <ArrowRight size={14} />
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
