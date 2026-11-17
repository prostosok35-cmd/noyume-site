import { useState } from 'react';
import { EyeOff, Eye } from 'lucide-react';
import { useAdultMode } from '@/context/AdultModeContext';
import { useLang } from '@/context/LanguageContext';
import AgeConfirmModal from './AgeConfirmModal';

/**
 * Тумблер 18+ (ТЗ Т-2): вкл → модал подтверждения возраста; выкл → мгновенно.
 * Иконка меняется, чтобы состояние читалось даже без тултипа.
 */
export default function AdultModeToggle() {
  const { adult, enable, disable } = useAdultMode();
  const { t } = useLang();
  const [modalOpen, setModalOpen] = useState(false);

  const handleClick = () => {
    if (adult) disable();
    else setModalOpen(true);
  };

  return (
    <>
      <button
        onClick={handleClick}
        className={`p-2 sm:p-2.5 rounded-lg border transition-all duration-200 ${
          adult
            ? 'border-red-400/40 text-red-400 hover:bg-red-400/10'
            : 'border-white/10 text-graphite-300 hover:text-white hover:border-white/20 hover:bg-white/5'
        }`}
        aria-label={adult ? t.age.active : t.age.title}
        title={adult ? t.age.active : t.age.title}
      >
        {adult ? <Eye size={18} /> : <EyeOff size={18} />}
      </button>

      <AgeConfirmModal
        open={modalOpen}
        onAccept={() => {
          enable(true);
          setModalOpen(false);
        }}
        onClose={() => setModalOpen(false)}
      />
    </>
  );
}
