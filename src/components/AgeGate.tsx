import { useEffect, useState } from 'react';
import { ShieldCheck, ShieldAlert, EyeOff } from 'lucide-react';
import { useLang } from '@/context/LanguageContext';
import { useAdultMode } from '@/context/AdultModeContext';
import { useRouter } from '@/router/Router';

const LS_GATE = 'yume:age-gate';

/**
 * Возрастной гейт при первом входе.
 *
 * Сайт показывает 18+ паки, арты и модели — значит, возраст нужно спросить
 * сразу, а не прятать подтверждение в Настройках. Взрослый выбор включает
 * режим 18+, «меньше 18» оставляет только SFW. Выбор запоминается; изменить
 * его можно в Настройках или тумблером 18+ (он спросит подтверждение заново).
 */
export default function AgeGate() {
  const { t } = useLang();
  const { route } = useRouter();
  const { adult, enable, disable } = useAdultMode();
  const [open, setOpen] = useState(() => {
    try {
      return !window.localStorage.getItem(LS_GATE);
    } catch {
      return true;
    }
  });

  // Если раньше выбрали «меньше 18», взрослый режим не должен остаться
  // включённым после сброса/переноса localStorage.
  useEffect(() => {
    try {
      if (window.localStorage.getItem(LS_GATE) === 'minor' && adult) disable();
    } catch {
      /* приватный режим — просто не запоминаем выбор */
    }
  }, [adult, disable]);

  // Админка — служебный экран владельца, гейт там только мешает.
  if (!open || route === 'admin') return null;

  const choose = (isAdult: boolean) => {
    try {
      window.localStorage.setItem(LS_GATE, isAdult ? 'adult' : 'minor');
    } catch {
      /* приватный режим — гейт покажется снова */
    }
    if (isAdult) enable(true);
    else disable();
    setOpen(false);
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto overscroll-contain bg-graphite-950/85 p-4 backdrop-blur-md animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="age-gate-title"
    >
      <div className="my-auto w-full max-w-md rounded-2xl border border-white/10 bg-graphite-900 p-6 shadow-2xl">
        <div className="flex items-center gap-3 mb-2">
          <span className="w-11 h-11 rounded-full bg-yume-500/15 border border-yume-400/30 flex items-center justify-center shrink-0">
            <ShieldCheck size={22} className="text-yume-300" />
          </span>
          <div>
            <span className="badge bg-red-500/15 text-red-300 border border-red-400/25 mb-1">18+</span>
            <h2 id="age-gate-title" className="font-display text-lg font-bold text-white">
              {t.age.gateTitle}
            </h2>
          </div>
        </div>

        <p className="text-sm text-graphite-300 leading-relaxed">{t.age.gateIntro}</p>

        <div className="mt-5 grid gap-2.5">
          <button
            onClick={() => choose(true)}
            className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-semibold bg-yume-500 text-yume-950 hover:bg-yume-400 active:scale-[0.99] transition-all"
          >
            <ShieldCheck size={16} />
            {t.age.gateAdult}
          </button>
          <button
            onClick={() => choose(false)}
            className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-semibold border border-white/15 text-graphite-200 hover:bg-white/5 active:scale-[0.99] transition-all"
          >
            <EyeOff size={16} />
            {t.age.gateMinor}
          </button>
        </div>

        <p className="mt-4 flex items-start gap-2 text-[11px] text-graphite-500 leading-relaxed">
          <ShieldAlert size={13} className="mt-0.5 shrink-0 text-graphite-500" />
          {t.age.gateHint}
        </p>
      </div>
    </div>
  );
}
