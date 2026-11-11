import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useYume } from '@/context/YumeContext';
import { useLang } from '@/context/LanguageContext';
import { CHAT_PACKS, chatPackPrice, type ChatPack } from '@/constants/economy';

/**
 * Покупка сообщений, когда дневная квота кончилась.
 *
 * Раньше единственным способом продолжить диалог было «1 Y за сообщение»,
 * и это не было видно: человек упирался в лимит и не понимал, что делать.
 * Пакет даёт единицы в запас со скидкой к поштучной цене, и они не сгорают.
 *
 * Недельная квота открывается по дням, поэтому бар всплывает уже в середине
 * дня, когда дневная порция потрачена, — это и есть точка, где нужен пакет.
 */
export default function ChatTopUp({ className = '' }: { className?: string }) {
  const { plan, chat, balance, buyChatMessages } = useYume();
  const { t } = useLang();
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (chat.freeLeft > 0) return null;

  const buy = async (pack: ChatPack) => {
    // Цену и размер пакета сервер знает по id — не доверяем клиенту.
    const res = await buyChatMessages(pack.id);
    if (!res.ok) {
      setNote(null);
      setError(res.error === 'network' ? t.chat.unknownError : t.chat.notEnough(res.need));
      return;
    }
    setError(null);
    setNote(t.chat.bought(pack.messages));
  };

  return (
    <div className={`rounded-xl border border-yume-400/25 bg-yume-500/10 px-3 py-2 ${className}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-yume-100">{t.chat.buyTitle}</span>
        <span className="text-[11px] text-graphite-400 flex-1 min-w-[8rem]">{t.chat.buySub}</span>
        {CHAT_PACKS.map((pack) => {
          const cost = chatPackPrice(pack, plan);
          const affordable = balance >= cost;
          return (
            <button
              key={pack.id}
              onClick={() => void buy(pack)}
              disabled={!affordable}
              title={affordable ? undefined : t.chat.notEnough(cost - balance)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border border-yume-400/40 text-yume-100 hover:bg-yume-500/20 active:scale-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Plus size={12} />
              {t.chat.buyPack(pack.messages, cost)}
            </button>
          );
        })}
      </div>
      {chat.weekUnlocked < chat.weekTotal && (
        <p className="mt-1 text-[11px] text-graphite-500">
          {t.chat.dripNext(chat.weekTotal - chat.weekUnlocked)}
        </p>
      )}
      {note && <p className="mt-1 text-[11px] text-emerald-300">{note}</p>}
      {error && <p className="mt-1 text-[11px] text-red-300">{error}</p>}
    </div>
  );
}
