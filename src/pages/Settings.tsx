import { useState, type ReactNode } from 'react';
import { Check, Coins, Database, Languages, ShieldAlert, Trash2 } from 'lucide-react';
import { useRouter } from '@/router/Router';
import { useLang, type Lang } from '@/context/LanguageContext';
import { useYume } from '@/context/YumeContext';
import { baseChatMessages } from '@/services/aiModels';
import { useAdultMode } from '@/context/AdultModeContext';
import { clearGenerations } from '@/data/generations';
import AgeConfirmModal from '@/components/AgeConfirmModal';

const LS_CHAT = 'yume:chat';

function Section({
  icon,
  title,
  subtitle,
  children,
}: {
  icon: ReactNode;
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  return (
    <section className="card p-6">
      <div className="flex items-center gap-3 mb-1">
        <div className="p-2 rounded-xl bg-yume-500/15 border border-yume-400/20 text-yume-300">
          {icon}
        </div>
        <h2 className="font-semibold text-white">{title}</h2>
      </div>
      <p className="text-sm text-graphite-400 mb-4">{subtitle}</p>
      {children}
    </section>
  );
}

/** Кнопка с inline-подтверждением: первый клик — вопрос, второй — действие. */
function ConfirmButton({
  label,
  confirmLabel,
  onConfirm,
}: {
  label: string;
  confirmLabel: string;
  onConfirm: () => void;
}) {
  const [armed, setArmed] = useState(false);
  return (
    <button
      onClick={() => {
        if (armed) {
          onConfirm();
          setArmed(false);
        } else {
          setArmed(true);
          window.setTimeout(() => setArmed(false), 3000); // просьба снята за 3 с
        }
      }}
      className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
        armed
          ? 'bg-red-500/80 text-white'
          : 'border border-white/10 text-graphite-300 hover:text-white hover:border-white/20'
      }`}
    >
      {armed ? confirmLabel : label}
    </button>
  );
}

export default function Settings() {
  const { navigate } = useRouter();
  const { t, lang, setLang } = useLang();
  const { balance, history, claim, claimBonus, chat } = useYume();
  const { adult, enable, disable } = useAdultMode();
  const [ageModal, setAgeModal] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);

  const done = (msg: string) => {
    setFlash(msg);
    window.setTimeout(() => setFlash(null), 2000);
  };

  const langs: { id: Lang; label: string }[] = [
    { id: 'ru', label: t.settings.russian },
    { id: 'en', label: t.settings.english },
  ];

  return (
    <div className="relative z-10 px-4 sm:px-6 lg:px-8 pt-24 pb-16 min-h-screen">
      <div className="max-w-3xl mx-auto space-y-4">
        <div className="reveal mb-2 flex items-center justify-between">
          <div>
            <h1 className="font-display text-3xl font-bold text-white">{t.settings.title}</h1>
            <p className="mt-1 text-graphite-400">{t.settings.sub}</p>
          </div>
          <button onClick={() => navigate('home')} className="btn-outline text-xs">
            {t.nav.home}
          </button>
        </div>

        {flash && (
          <div
            role="status"
            className="rounded-xl border border-green-400/30 bg-green-400/10 px-4 py-2.5 text-sm text-green-300 flex items-center gap-2"
          >
            <Check size={14} />
            {flash}
          </div>
        )}

        {/* Язык */}
        <Section
          icon={<Languages size={18} />}
          title={t.settings.language}
          subtitle={t.settings.languageSub}
        >
          <div className="grid grid-cols-2 gap-3">
            {langs.map((l) => (
              <button
                key={l.id}
                onClick={() => setLang(l.id)}
                className={`px-4 py-3 rounded-xl text-sm font-medium border transition-all ${
                  lang === l.id
                    ? 'border-yume-400/50 bg-yume-500/15 text-yume-100'
                    : 'border-white/10 text-graphite-300 hover:text-white hover:border-white/20'
                }`}
              >
                {l.label}
                {lang === l.id && <span className="ml-2 text-yume-300">✓</span>}
              </button>
            ))}
          </div>
        </Section>

        {/* 18+ */}
        <Section
          icon={<ShieldAlert size={18} />}
          title={t.settings.adult}
          subtitle={adult ? t.settings.adultOn : t.settings.adultOff}
        >
          <div className="flex items-center justify-between gap-4">
            <div
              className={`text-sm ${adult ? 'text-red-300' : 'text-graphite-400'}`}
            >
              {adult ? t.settings.adultOn : t.settings.adultOff}
            </div>
            <button
              onClick={() => (adult ? disable() : setAgeModal(true))}
              className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all ${
                adult
                  ? 'border border-white/10 text-graphite-300 hover:text-white hover:border-white/20'
                  : 'bg-red-500/80 text-white hover:bg-red-500'
              }`}
            >
              {adult ? t.settings.adultDisable : t.settings.adultEnable}
            </button>
          </div>
        </Section>

        {/* Токены */}
        <Section
          icon={<Coins size={18} />}
          title={t.settings.tokens}
          subtitle={t.settings.tokensSub}
        >
          <div className="space-y-2 mb-4">
            <div className="flex items-center justify-between">
              <span className="text-sm text-graphite-400">{t.settings.balance}</span>
              <span className="flex items-center gap-1.5 font-display text-xl text-yume-300">
                <span className="text-yume-400">◆</span>
                {balance} <span className="text-sm text-graphite-500">Y</span>
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-sm text-graphite-400">{t.settings.chatBalance}</span>
              <span className="flex items-center gap-1.5 font-display text-xl text-sky-300">
                <span className="text-sky-300">✦</span>
                {baseChatMessages(chat.costLeft)}{' '}
                <span className="text-sm text-graphite-500">{t.chat.messagesUnit}</span>
                {chat.balance > 0 && (
                  <span className="text-[11px] font-normal text-graphite-500">
                    ({t.yume.chatWallet(chat.balance)})
                  </span>
                )}
              </span>
            </div>
          </div>

          {/* Карточка награды: недельный пакет Y и бюджет чата */}
          <div className="rounded-xl border border-yume-400/25 bg-yume-500/10 p-4 mb-4">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div>
                <p className="text-sm font-semibold text-white">
                  {t.settings.reward} · {t.settings.rewardAmount(claim.nextChatY)}
                </p>
                <p className="text-xs text-graphite-400 mt-0.5">
                  {t.settings.rewardWeekly(
                    baseChatMessages(claim.dailyChatKopecks),
                    claim.nextChatY,
                  )}
                </p>
              </div>
              {claim.ready ? (
                <button
                  onClick={async () => {
                    if (await claimBonus()) done(t.settings.rewardClaimed);
                  }}
                  className="px-4 py-2 rounded-xl text-sm font-semibold bg-yume-500 text-white hover:bg-yume-400 active:scale-95 transition-all"
                >
                  {t.settings.rewardReady}
                </button>
              ) : (
                <span className="px-4 py-2 rounded-xl text-sm font-medium border border-white/10 text-graphite-400">
                  {t.settings.rewardWait()}
                </span>
              )}
            </div>
          </div>

          <p className="text-xs text-graphite-500 mb-2">{t.settings.topupSoon}</p>

          <h3 className="text-sm font-medium text-graphite-300 mt-5 mb-2">{t.settings.history}</h3>
          {history.length === 0 ? (
            <p className="text-sm text-graphite-500">{t.settings.emptyHistory}</p>
          ) : (
            <ul className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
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
        </Section>

        {/* Данные */}
        <Section
          icon={<Database size={18} />}
          title={t.settings.data}
          subtitle={t.settings.dataSub}
        >
          <div className="flex flex-wrap gap-3">
            <ConfirmButton
              label={t.settings.clearFeed}
              confirmLabel={t.settings.confirmAgain}
              onConfirm={() => {
                clearGenerations();
                done(t.settings.done);
              }}
            />
            <ConfirmButton
              label={t.settings.clearChats}
              confirmLabel={t.settings.confirmAgain}
              onConfirm={() => {
                try {
                  window.localStorage.removeItem(LS_CHAT);
                } catch {
                  /* ignore */
                }
                done(t.settings.done);
              }}
            />
            <div className="flex items-center gap-2 text-graphite-500 text-sm self-center" aria-hidden>
              <Trash2 size={14} />
            </div>
          </div>
        </Section>

        <AgeConfirmModal
          open={ageModal}
          onAccept={() => {
            enable(true);
            setAgeModal(false);
            done(t.settings.done);
          }}
          onClose={() => setAgeModal(false)}
        />
      </div>
    </div>
  );
}
