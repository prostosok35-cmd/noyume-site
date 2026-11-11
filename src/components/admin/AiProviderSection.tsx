import { useEffect, useState } from 'react';
import { KeyRound, Save, AlertCircle } from 'lucide-react';
import { fetchAiSettings, saveAiSettings, type AiSettings } from '@/services/aiChat';
import { getAdminPassword } from '@/utils/admin';

/**
 * Админский конфиг AI-прокси. Ключи провайдеров здесь НЕ показываются и не
 * вводятся: они живут только в Secrets edge-function (см. подсказку ниже), а
 * пользователь сайта не может ни выбрать провайдера, ни вытащить ключ.
 *
 * Каталог работает на двух провайдерах: Ofox (текст, картинки, видео, TTS)
 * и Problembo (картинки 18+, видео, музыка).
 */
export default function AiProviderSection() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [status, setStatus] = useState<AiSettings | null>(null);
  const [systemPrompt, setSystemPrompt] = useState('');
  const [modelsText, setModelsText] = useState('');

  useEffect(() => {
    let alive = true;
    const password = getAdminPassword();
    if (!password) {
      setError('Нет админ-сессии');
      setLoading(false);
      return;
    }
    fetchAiSettings(password)
      .then((s) => {
        if (!alive) return;
        setStatus(s);
        setSystemPrompt(s.systemPrompt);
        setModelsText(s.allowedModels.join(', '));
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Не удалось загрузить настройки'))
      .finally(() => setLoading(false));
    return () => {
      alive = false;
    };
  }, []);

  const save = async () => {
    const password = getAdminPassword();
    if (!password) {
      setError('Нет админ-сессии');
      return;
    }
    setSaving(true);
    setError('');
    setSaved(false);
    try {
      const allowedModels = modelsText
        .split(',')
        .map((m) => m.trim())
        .filter(Boolean);
      await saveAiSettings(password, { systemPrompt, allowedModels });
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2000);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Сохранение не удалось');
    } finally {
      setSaving(false);
    }
  };

  const inputCls =
    'w-full rounded-xl border border-white/10 bg-graphite-950/60 px-3 py-2.5 text-sm text-white placeholder:text-graphite-500 focus:outline-none focus:border-yume-500/60';

  if (loading) return <p className="text-sm text-graphite-400">Загрузка настроек…</p>;

  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-display text-lg font-bold text-white mb-1 flex items-center gap-2">
          <KeyRound size={18} className="text-yume-300" />
          AI Provider
        </h2>
        <p className="text-sm text-graphite-400">
          Ключ и промпт живут на сервере; пользователь платит Y, провайдера выбираешь ты.
        </p>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
          <AlertCircle size={16} className="mt-0.5 shrink-0" />
          <span className="whitespace-pre-wrap">{error}</span>
        </div>
      )}

      {/* Статус ключей: провайдер без ключа отдаёт своим моделям 503 */}
      <div className="grid gap-2 sm:grid-cols-2">
        {(
          [
            ['Ofox', 'OFOX_API_KEY', status?.providers?.ofox],
            ['Problembo', 'PROBLEMBO_API_TOKEN', status?.providers?.problembo],
          ] as const
        ).map(([name, env, ok]) => (
          <div
            key={env}
            className={`rounded-xl p-3 text-sm ${
              ok
                ? 'border border-green-400/30 bg-green-400/10 text-green-300'
                : 'border border-amber-400/30 bg-amber-400/10 text-amber-300'
            }`}
          >
            <strong className="text-white">{name}</strong>{' '}
            {status === null ? '—' : ok ? 'ключ задан' : `ключа нет — задай ${env}`}
          </div>
        ))}
      </div>

      <div>
        <label className="block text-xs font-medium text-graphite-300 mb-1.5">Белый список моделей (через запятую)</label>
        <input
          value={modelsText}
          onChange={(e) => setModelsText(e.target.value)}
          className={inputCls}
          placeholder="openai/gpt-6-luna|GPT-6 Luna||1, deepseek/deepseek-v4.1-flash|DeepSeek||2"
        />
        <p className="mt-1 text-[11px] text-graphite-500">
          Только эти модели появятся в выборе у пользователей чата.
        </p>
      </div>

      <div>
        <label className="block text-xs font-medium text-graphite-300 mb-1.5">Системный промпт (персона)</label>
        <textarea
          value={systemPrompt}
          onChange={(e) => setSystemPrompt(e.target.value)}
          rows={6}
          className={`${inputCls} resize-none`}
          placeholder="Ты — ролевой собеседник NoYume…"
        />
        <p className="mt-1 text-[11px] text-graphite-500">
          Добавляется сервером к каждому сообщению, если у чата нет карточки персонажа.
        </p>
      </div>

      <div className="flex items-center gap-3">
        <button onClick={save} disabled={saving} className="btn-primary text-sm disabled:opacity-50">
          <Save size={16} />
          {saving ? 'Сохраняю…' : 'Сохранить'}
        </button>
        {saved && <span className="text-sm text-green-300">Сохранено ✓</span>}
      </div>

      {/* Как задать ключ — в терминале, не здесь */}
      <div className="rounded-xl border border-white/10 bg-graphite-950/40 p-3 text-xs text-graphite-400">
        <p className="mb-1.5 text-graphite-300">Ключи задаются серверно (не здесь!):</p>
        <code className="block whitespace-pre-wrap break-all text-yume-200">
          {`# Ofox — чат, картинки, видео, TTS (ключ из app.ofox.ai):
npx supabase functions secrets set OFOX_API_KEY=sk-...

# Problembo — картинки 18+, видео, музыка (токен начинается с pbo_pat_):
npx supabase functions secrets set PROBLEMBO_API_TOKEN=pbo_pat_...

# Необязательно: доппровайдеры картой (имя → base_url + имя секрета)
npx supabase functions secrets set AI_PROVIDERS_JSON='{"myprov":{"base_url":"https://.../v1","key_env":"MYPROV_KEY"}}'`}
        </code>
        <p className="mt-1.5 text-[11px] text-graphite-500">
          В моделях ([AI Models] → provider) указываешь "ofox" или "problembo". id модели — точный
          id каталога провайдера: для Ofox с префиксом ("openai/gpt-6-luna"), для Problembo как в
          их каталоге ("waifu-studio-2.6"). Старые vibecode/venice-модели выключены миграцией
          20261111203000_ofox_problembo_catalog.sql.
        </p>
      </div>
    </div>
  );
}
