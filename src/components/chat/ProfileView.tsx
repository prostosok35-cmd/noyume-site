import { ArrowLeft, Lock, MessageCircle } from 'lucide-react';
import { useLang } from '@/context/LanguageContext';
import { useAdultMode } from '@/context/AdultModeContext';
import SmartImage from '@/components/SmartImage';
import type { ChatCharacterRow } from '@/utils/admin';
import { AdultBadge } from './RosterCard';

/**
 * Профиль персонажа (второй уровень вкладки): обложка, описание и
 * вход в диалог. 18+-персонажи без взрослого режима — заперты.
 */
export function ProfileView({
  character,
  onBack,
  onOpenChat,
}: {
  character: ChatCharacterRow;
  onBack: () => void;
  onOpenChat: () => void;
}) {
  const { t } = useLang();
  const { adult } = useAdultMode();
  const isLocked = character.category === 'adult' && !adult;

  return (
    <div className="relative z-10 px-4 sm:px-6 lg:px-8 pt-24 pb-16 min-h-screen">
      <div className="max-w-2xl mx-auto">
        <button
          onClick={onBack}
          className="p-2 rounded-lg text-graphite-300 hover:text-white hover:bg-white/5 mb-4"
          aria-label={t.chat.back}
        >
          <ArrowLeft size={18} />
        </button>

        <div className="card overflow-hidden reveal">
          <div className="h-56 sm:h-72 w-full bg-graphite-900 border-b border-white/5">
            <SmartImage
              src={character.avatar_url ?? ''}
              alt={character.name}
              fallbackLabel={character.name}
              className="w-full h-full object-cover"
            />
          </div>
          <div className="p-6">
            <div className="flex items-center gap-2">
              <h1 className="font-display text-2xl font-bold text-white">{character.name}</h1>
              {character.category === 'adult' && <AdultBadge />}
            </div>
            {character.tagline && <p className="text-sm text-yume-200 mt-1">{character.tagline}</p>}
            {character.description && (
              <p className="text-sm text-graphite-300 mt-4 whitespace-pre-line leading-relaxed">
                {character.description}
              </p>
            )}

            {isLocked ? (
              <div className="mt-6 flex items-center gap-2 text-sm text-red-300">
                <Lock size={14} />
                {t.chat.locked}
              </div>
            ) : (
              <button onClick={onOpenChat} className="btn-primary mt-6 flex items-center gap-2">
                <MessageCircle size={16} />
                {t.chat.startChat}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
