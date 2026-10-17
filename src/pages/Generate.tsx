import { useEffect, useMemo, useState } from 'react';
import {
  Sparkles,
  Loader2,
  AlertCircle,
  ImagePlus,
  Film,
  AudioLines,
  Image as ImageIcon,
} from 'lucide-react';
import { useYume } from '@/context/YumeContext';
import { useAdultMode } from '@/context/AdultModeContext';
import { useLang } from '@/context/LanguageContext';
import { useRouter } from '@/router/Router';
import FreeChat from '@/components/studio/FreeChat';
import {
  fetchStudioModels,
  generateImageViaProxy,
  generateSpeechViaProxy,
  generateVideoViaProxy,
  studioModelLabel,
  visibleStudioModels,
  type StudioKind,
  type StudioModel,
} from '@/services/aiModels';
import { addGeneration } from '@/data/generations';

/**
 * Студия: текст (FreeChat) + генерации (картинки/видео/аудио) из каталога
 * ai_models. Каталог правит админ в админке (раздел AI Models) — код не нужен.
 * Цена видна ДО нажатия; списание через useYume.spend, при ошибке — refund.
 */

const RATIOS = [
  { label: '1:1', width: 1024, height: 1024 },
  { label: '3:4', width: 768, height: 1024 },
] as const;

/** Разрешения картинок: 1K базовое, 2K/4K — дороже (цены ×1.5/×3 от базовой модели). */
const RESOLUTIONS = [
  { label: '1K', mult: 1 },
  { label: '2K', mult: 1.5 },
  { label: '4K', mult: 3 },
] as const;

function sizeFor(res: (typeof RESOLUTIONS)[number]['label'], ratio: string): string {
  const base = RATIOS.find((r) => r.label === ratio) ?? RATIOS[0];
  const k = res === '4K' ? 3 : res === '2K' ? 2 : 1;
  return `${base.width * k}x${base.height * k}`;
}

type Tab = Exclude<StudioKind, 'chat' | 'image-edit'>;

const TABS: { id: Tab; key: 'tabImage' | 'tabVideo' | 'tabAudio'; icon: typeof ImageIcon }[] = [
  { id: 'image', key: 'tabImage', icon: ImageIcon },
  { id: 'video', key: 'tabVideo', icon: Film },
  { id: 'audio', key: 'tabAudio', icon: AudioLines },
];

export default function Generate() {
  const { balance, spend, refund } = useYume();
  const { adult } = useAdultMode();
  const { t } = useLang();
  const { navigate } = useRouter();

  const [rows, setRows] = useState<StudioModel[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('image');
  const [modelId, setModelId] = useState('');
  const [prompt, setPrompt] = useState('');
  const [ratio, setRatio] = useState<(typeof RATIOS)[number]['label']>('1:1');
  const [resolution, setResolution] = useState<(typeof RESOLUTIONS)[number]['label']>('1K');
  const [voice, setVoice] = useState('alloy');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [media, setMedia] = useState<{ kind: Tab; url: string; model: string; chargedY: number } | null>(
    null,
  );

  useEffect(() => {
    let alive = true;
    fetchStudioModels()
      .then((list) => {
        if (!alive) return;
        setRows(list);
      })
      .catch((e) => setLoadError(e instanceof Error ? e.message : 'Ошибка загрузки моделей'));
    return () => {
      alive = false;
    };
  }, []);

  const models = useMemo(() => visibleStudioModels(rows, tab, adult), [rows, tab, adult]);

  const model: StudioModel | undefined = models.find((m) => m.id === modelId);
  /** 2K/4K дороже базовой цены модели (разрешение ×1.5/×3). */
  const resolutionMult = resolution === '4K' ? 3 : resolution === '2K' ? 1.5 : 1;
  const rawPrice = model ? Math.ceil(model.price_y * resolutionMult) : null;
  const priceY = model ? (model.price_unit === 'video-quote' ? null : rawPrice) : null;
  const missing = priceY !== null && balance < priceY ? priceY - balance : 0;

  const selectTab = (next: Tab) => {
    setTab(next);
    setModelId('');
    setError(null);
  };

  const runGeneration = async () => {
    if (!model || priceY === null || busy || !prompt.trim()) return;
    setError(null);
    setBusy(true);
    try {
      if (!spend(priceY, `студия: ${studioModelLabel(model)}`)) {
        setError(t.gen.notEnough(missing));
        return;
      }
      let url: string;
      if (tab === 'image') {
        const size = sizeFor(resolution, ratio);
        url = await generateImageViaProxy(model, prompt.trim(), size);
      } else if (tab === 'video') {
        url = await generateVideoViaProxy(model, prompt.trim());
      } else {
        url = await generateSpeechViaProxy(model, prompt.trim(), voice.trim() || 'alloy');
      }
      if (tab === 'image') {
        addGeneration({
          prompt: prompt.trim(),
          modelId: model.api_id,
          rating: model.rating,
          kind: 'image',
          imageUrl: url,
          chargedY: priceY,
        });
      }
      setMedia({ kind: tab, url, model: studioModelLabel(model), chargedY: priceY });
    } catch (e) {
      refund(priceY, `студия: ошибка — ${studioModelLabel(model)}`);
      setError(e instanceof Error ? e.message : t.gen.unknownError);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <div className="mb-8">
        <h1 className="font-display text-3xl font-bold text-white flex items-center gap-3">
          <Sparkles className="text-yume-400" size={28} />
          {t.gen.title}
        </h1>
        <p className="text-graphite-400 mt-2">{t.gen.subtitle}</p>
      </div>

      <div className="grid md:grid-cols-[1fr_320px] gap-6">
        {/* Текст — свободный чат с моделями */}
        <div className="md:col-span-2">
          <FreeChat />
        </div>

        {/* Вкладки генерации */}
        <div className="md:col-span-2 rounded-2xl border border-white/10 bg-graphite-900/60 p-6 space-y-5">
          <div className="flex gap-2 flex-wrap">
            {TABS.map(({ id, key, icon: Icon }) => (
              <button
                key={id}
                onClick={() => selectTab(id)}
                className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium border transition-all ${
                  tab === id
                    ? 'border-yume-500 bg-yume-500/10 text-white'
                    : 'border-white/10 text-graphite-300 hover:border-white/25 hover:bg-white/5'
                }`}
              >
                <Icon size={16} />
                {t.gen[key]}
              </button>
            ))}
          </div>

          {loadError ? (
            <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
              <AlertCircle size={16} className="mt-0.5 shrink-0" />
              <span>{loadError}</span>
            </div>
          ) : models.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/15 p-6 text-sm text-graphite-500">
              {t.gen.noModels}
            </div>
          ) : (
            <>
              {/* Модель */}
              <div>
                <label className="block text-sm font-medium text-white mb-2">{t.gen.model}</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {models.map((m) => {
                    const active = m.id === modelId;
                    return (
                      <button
                        key={m.id}
                        onClick={() => setModelId(m.id)}
                        className={`text-left rounded-xl border p-3 transition-all ${
                          active
                            ? 'border-yume-500 bg-yume-500/10'
                            : 'border-white/10 hover:border-white/25 hover:bg-white/5'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-white">{studioModelLabel(m)}</span>
                          <span
                            className={`text-xs font-bold px-1.5 py-0.5 rounded ${
                              m.rating === 'adult'
                                ? 'bg-red-500/20 text-red-300'
                                : 'bg-emerald-500/20 text-emerald-300'
                            }`}
                          >
                            {m.rating === 'adult' ? '18+' : 'SFW'}
                          </span>
                        </div>
                        <div className="text-xs mt-1">
                          <span className="text-yume-300 font-semibold">◆ {m.price_y} Y</span>
                          <span className="text-graphite-400"> · {m.provider}</span>
                          {m.tags.length > 0 && (
                            <span className="text-graphite-400"> · {m.tags.slice(0, 2).join(', ')}</span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Промпт / текст для озвучки */}
              <div>
                <label className="block text-sm font-medium text-white mb-2">
                  {tab === 'audio' ? t.gen.audioInput : t.gen.prompt}
                </label>
                <textarea
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  rows={4}
                  placeholder={tab === 'audio' ? t.gen.audioInputHint : t.gen.placeholderPrompt}
                  className="w-full rounded-xl border border-white/10 bg-graphite-950/60 px-4 py-3 text-sm text-white placeholder:text-graphite-500 focus:outline-none focus:border-yume-500/60 resize-none"
                />
              </div>

              {/* Голос — только для аудио */}
              {tab === 'audio' && (
                <div>
                  <label className="block text-sm font-medium text-white mb-2">{t.gen.voice}</label>
                  <input
                    value={voice}
                    onChange={(e) => setVoice(e.target.value)}
                    placeholder="alloy"
                    className="w-full rounded-xl border border-white/10 bg-graphite-950/60 px-4 py-3 text-sm text-white placeholder:text-graphite-500 focus:outline-none focus:border-yume-500/60"
                  />
                </div>
              )}

              {/* Разрешение + соотношение — для картинок */}
              {tab === 'image' && (
                <div>
                  <label className="block text-sm font-medium text-white mb-2">{t.gen.resolution}</label>
                  <div className="flex gap-2 mb-4">
                    {RESOLUTIONS.map((r) => (
                      <button
                        key={r.label}
                        onClick={() => setResolution(r.label)}
                        className={`px-4 py-2 rounded-lg text-sm font-medium border transition-all ${
                          resolution === r.label
                            ? 'border-yume-500 bg-yume-500/10 text-white'
                            : 'border-white/10 text-graphite-300 hover:border-white/25 hover:bg-white/5'
                        }`}
                      >
                        {r.label}
                        {r.mult > 1 && (
                          <span className="ml-1 text-[10px] text-graphite-500">×{r.mult}</span>
                        )}
                      </button>
                    ))}
                  </div>
                  <label className="block text-sm font-medium text-white mb-2">{t.gen.ratio}</label>
                  <div className="flex gap-2">
                    {RATIOS.map((r) => (
                      <button
                        key={r.label}
                        onClick={() => setRatio(r.label)}
                        className={`px-4 py-2 rounded-lg text-sm font-medium border transition-all ${
                          ratio === r.label
                            ? 'border-yume-500 bg-yume-500/10 text-white'
                            : 'border-white/10 text-graphite-300 hover:border-white/25 hover:bg-white/5'
                        }`}
                      >
                        {r.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Цена до нажатия + кнопка */}
              <div className="rounded-xl border border-white/10 bg-graphite-950/40 p-4">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="text-sm">
                    <span className="text-graphite-300">{t.gen.willCost} </span>
                    <span className="text-yume-300 font-bold">◆ {priceY ?? '—'} Y</span>
                    <span className="text-graphite-400"> · {t.gen.balance}: {balance} Y</span>
                  </div>
                  <button
                    onClick={runGeneration}
                    disabled={busy || !model || !prompt.trim()}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl font-semibold text-sm bg-yume-500 text-white hover:bg-yume-400 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
                  >
                    {busy ? <Loader2 size={16} className="animate-spin" /> : tab === 'audio' ? <AudioLines size={16} /> : tab === 'video' ? <Film size={16} /> : <ImagePlus size={16} />}
                    {busy ? t.gen.generating : tab === 'audio' ? t.gen.speak : t.gen.generate}
                  </button>
                </div>
                {missing > 0 && !busy && (
                  <p className="text-xs text-amber-300 mt-2">{t.gen.notEnough(missing)}</p>
                )}
              </div>

              {error && (
                <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
                  <AlertCircle size={16} className="mt-0.5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}
            </>
          )}
        </div>

        {/* Результат */}
        <div className="md:col-span-2 rounded-2xl border border-white/10 bg-graphite-900/60 p-6">
          <h2 className="text-sm font-semibold text-graphite-300 mb-3">{t.gen.result}</h2>
          {media ? (
            <div className="space-y-3">
              {media.kind === 'image' && (
                <img src={media.url} alt="generated" className="w-full rounded-xl border border-white/10" />
              )}
              {media.kind === 'video' && (
                <video src={media.url} controls className="w-full rounded-xl border border-white/10" />
              )}
              {media.kind === 'audio' && (
                <audio src={media.url} controls className="w-full" />
              )}
              <p className="text-xs text-graphite-400">
                {media.model} · −{media.chargedY} Y
              </p>
              <button
                onClick={() => navigate('home')}
                className="w-full px-4 py-2 rounded-xl text-sm font-medium border border-white/10 text-graphite-200 hover:bg-white/5 transition-all"
              >
                {t.gen.toFeed}
              </button>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-white/15 p-8 text-center text-sm text-graphite-500">
              {busy ? t.gen.waiting : t.gen.empty}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
