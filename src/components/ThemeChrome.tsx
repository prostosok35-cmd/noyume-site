import { useEffect, useState } from 'react';
import { useAppearance } from '@/context/AppearanceContext';

/**
 * Хром темы — то, что делает её стилем, а не палитрой.
 *
 * Windows XP: панель задач с «Пуском», чипом открытого окна и часами —
 *   ровно как в Luna. Панель живёт только на десктопе (CSS), на телефоне
 *   она съедала бы высоту экрана.
 * Y2K: плавающие глянцевые пузыри поверх обоев.
 *
 * Компонент ничего не блокирует: слой декоративный (pointer-events: none),
 * кнопка «Пуск» открывает панель оформления — это единственный интерактив.
 */
export default function ThemeChrome({ onOpenAppearance }: { onOpenAppearance: () => void }) {
  const { settings } = useAppearance();
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  if (settings.theme === 'windows-xp') {
    const time = now.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    return (
      <div className="xp-taskbar" aria-hidden={false}>
        <button type="button" className="xp-start" onClick={onOpenAppearance} title="Открыть оформление">
          <span className="xp-start-dot" aria-hidden />
          Пуск
        </button>
        <span className="xp-task-chip">
          <span aria-hidden>◆</span>
          NoYume
        </span>
        <span className="xp-tray">
          <span aria-hidden>🔊</span>
          <span>{time}</span>
        </span>
      </div>
    );
  }

  if (settings.theme === 'y2k') {
    return (
      <div aria-hidden className="pointer-events-none">
        <span className="y2k-orb y2k-orb--a" />
        <span className="y2k-orb y2k-orb--b" />
        <span className="y2k-orb y2k-orb--c" />
      </div>
    );
  }

  return null;
}
