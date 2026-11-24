import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Sparkles,
  Loader2,
  AlertCircle,
  ImagePlus,
  Film,
  AudioLines,
  Image as ImageIcon,
  RefreshCw,
  Wallet,
  Pencil,
  Download,
  Images,
} from 'lucide-react';
import { useYume } from '@/context/YumeContext';
import { useAdultMode } from '@/context/AdultModeContext';
import { useLang } from '@/context/LanguageContext';
import { useRouter } from '@/router/Router';
import FreeChat from '@/components/studio/FreeChat';
import ProviderBoard from '@/components/studio/ProviderBoard';
import {
  AUDIO_KINDS,
  estimateCostY,
  fetchStudioModels,
  generateAudioViaProxy,
  generateImageViaProxy,
  generateSpeechViaProxy,
  generateVideoViaProxy,
  priceForModel,
  ProxyPaymentError,
  studioModelLabel,
  visibleStudioModels,
  type StudioKind,
  type StudioModel,
} from '@/services/aiModels';
import { addGeneration, setGenerationFileId } from '@/data/generations';
import { providerErrorMessage } from '@/services/providerErrors';
import { requestGallery, uploadUserMedia, type GalleryStatusValue } from '@/services/userFiles';
import { downloadFile, mediaExtension } from '@/utils/download';
import { loadWithQuietRetry } from '@/services/silentRetry';
import { PLANS, discountPercent, formatY, isModelAllowed } from '@/constants/economy';

/**
 * Студия: слева — инструменты и панель провайдеров (Venice AI, VibeCode…),
 * справа — параметры, цена до нажатия и результат.
 * Цена = базовая цена модели × разрешение − скидка тарифа, но не ниже
 * безубыточной (себестоимость × 1.15). Для quote-моделей (видео/музыка)
 * цену с наценкой тарифа считает сервер. Y списывает ai-proxy до вызова
 * провайдера; при сбое он же возвращает их по квитанции.
 */

const RATIOS = [
  { label: '1:1', width: 1024, height: 1024 },
  { label: '3:4', width: 768, height: 1024 },
] as const;

/** Разрешения картинок: 1K базовое, 2K/4K — дороже (цены ×1.5/×3). */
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

/** id инструментов студии; аудио-вкладка собирает tts + music + sfx. */
type Tool = 'image' | 'video' | 'audio';

const TOOLS: { id: Tool; key: 'tabImage' | 'tabVideo' | 'tabAudio'; icon: typeof ImageIcon }[] = [
  { id: 'image', key: 'tabImage', icon: ImageIcon },
  { id: 'video', key: 'tabVideo', icon: Film },
  { id: 'audio', key: 'tabAudio', icon: AudioLines },
];

/** Параметры видео: у Venice длительность и соотношение влияют на цену. */
const VIDEO_DURATION = '5s';
const VIDEO_ASPECT = '16:9';
/** Длительность музыкального трека/звука, сек (quote-модели). */
const AUDIO_SECONDS = 15;

export default function Generate() {
  const { balance, plan, claim } = useYume();
  const { adult } = useAdultMode();
  const { t } = useLang();
  const { navigate } = useRouter();

  const [rows, setRows] = useState<StudioModel[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>('image');
  const [modelId, setModelId] = useState('');
  const [prompt, setPrompt] = useState('');
  const [ratio, setRatio] = useState<(typeof RATIOS)[number]['label']>('1:1');
  const [resolution, setResolution] = useState<(typeof RESOLUTIONS)[number]['label']>('1K');
  const [voice, setVoice] = useState('alloy');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Цена quote-моделей (видео/музыка): спрашиваем у провайдера до списания. */
  const [quoteY, setQuoteY] = useState<number | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  // Захват балансирующих переменных в ref — замыкание не протухает при ремаунте.
  const busyRef = useRef(false);
  const [media, setMedia] = useState<{
    kind: Tool;
    url: string;
    model: string;
    chargedY: number;
    adult: boolean;
  } | null>(null);
  /** Состояние сохранения результата: idle | saving | saved(fileId) | error. */
  const [savedState, setSavedState] = useState<{
    status: 'idle' | 'saving' | 'saved' | 'error';
    fileId?: string;
    msg?: string;
  }>({ status: 'idle' });
  /** Статус заявки в публичную галерею (модерация). */
  const [galleryState, setGalleryState] = useState<{
    status: 'idle' | GalleryStatusValue;
    note?: string | null;
    msg?: string;
  }>({ status: 'idle' });

  useEffect(() => {
    let alive = true;
    // Тихий автоповтор при сбоях загрузки каталога (AnyChars, часть 4).
    loadWithQuietRetry(() => fetchStudioModels(), 1500)
      .then((list) => {
        if (!alive) return;
        setRows(list);
      })
      .catch((e) => setLoadError(e instanceof Error ? e.message : 'Ошибка загрузки моделей'));
    return () => {
      alive = false;
    };
  }, []);

  /** Виды каталога для инструмента: аудио — это tts + music + sfx. */
  const toolKinds = (x: Tool): StudioKind[] => (x === 'audio' ? AUDIO_KINDS : [x]);

  /** Доступные на тарифе и закрытые (чтобы видеть, что откроет подписка). */
  const { models, locked } = useMemo(() => {
    const all = toolKinds(tool).flatMap((k) => visibleStudioModels(rows, k, adult));
    return {
      models: all.filter((m) => isModelAllowed(m.tier, plan)),
      locked: all.filter((m) => !isModelAllowed(m.tier, plan)),
    };
  }, [rows, tool, adult, plan]);

  // Модель выбрана всегда: если текущая недоступна — берём первую рабочую.
  useEffect(() => {
    setModelId((cur) => {
      if (cur && models.some((m) => m.id === cur)) return cur;
      return (models.find((m) => m.health_status !== 'down') ?? models[0])?.id ?? '';
    });
  }, [models]);

  const model: StudioModel | undefined = models.find((m) => m.id === modelId);
  /** 2K/4K дороже базовой цены модели (разрешение ×1.5/×3). */
  const resolutionMult = resolution === '4K' ? 3 : resolution === '2K' ? 1.5 : 1;
  /** Цену этих единиц знает только провайдер — берём quote до списания. */
  const needsQuote = model?.price_unit === 'video-quote' || model?.price_unit === 'audio-quote';
  // Quote-модели: сервер отдаёт уже готовую цену с наценкой тарифа (не ниже
  // себестоимости), поэтому скидку второй раз не применяем. Для TTS цена
  // считается за 200 символов — ровно так же, как её списывает ai-proxy.
  const ttsMult = Math.max(1, Math.ceil(prompt.trim().length / 200));
  const priceUnits =
    model?.kind === 'tts' ? ttsMult : model?.kind === 'image' ? resolutionMult : 1;
  const priceY = model
    ? needsQuote
      ? quoteY
      : priceForModel(model, plan, priceUnits)
    : null;
  /**
   * Бесплатная картинка дня: сервер отдаёт её только за стандартный 1K
   * (1024x1024 / 768x1024), поэтому 2K/4K и видео считаются как обычно.
   */
  const freeImage = model?.kind === 'image' && resolution === '1K' && claim.imageReady;
  const effectivePrice = freeImage ? 0 : priceY;
  const missing =
    effectivePrice !== null && balance < effectivePrice ? effectivePrice - balance : 0;

  // Quote запрашивается при выборе модели (не на каждый символ промпта:
  // цена зависит только от длительности/формата).
  useEffect(() => {
    setQuoteY(null);
    setQuoteError(null);
    if (!model || !needsQuote) return;
    let alive = true;
    estimateCostY({
      modelKind: model.kind,
      modelId: model.api_id,
      provider: model.provider,
      plan,
      ...(model.kind === 'video' ? { duration: VIDEO_DURATION, aspectRatio: VIDEO_ASPECT } : {}),
      ...(model.kind === 'music' || model.kind === 'sfx' ? { duration: AUDIO_SECONDS } : {}),
    })
      .then((y) => {
        if (alive) setQuoteY(y);
      })
      .catch(() => {
        if (alive) setQuoteError(t.gen.unknownError);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model?.id, needsQuote, plan]);

  const selectTool = (next: Tool) => {
    setTool(next);
    setModelId('');
    setError(null);
  };

  /** Выбор модели: инструмент едет за ней (видео → видео, музыка → аудио). */
  const pickModel = (id: string) => {
    setModelId(id);
    const kind = rows.find((r) => r.id === id)?.kind;
    if (kind === 'video' && tool !== 'video') setTool('video');
    else if (kind && AUDIO_KINDS.includes(kind) && tool !== 'audio') setTool('audio');
    else if (kind === 'image' && tool !== 'image') setTool('image');
  };

  const runGeneration = async () => {
    if (!model || effectivePrice === null || busy || !prompt.trim()) return;
    setError(null);
    setGalleryState({ status: 'idle' });
    setBusy(true);
    busyRef.current = true;
    let localArtId: string | null = null;
    try {
      let url: string;
      if (model.kind === 'image' || model.kind === 'image-edit') {
        url = await generateImageViaProxy(model, prompt.trim(), sizeFor(resolution, ratio));
      } else if (model.kind === 'video') {
        url = await generateVideoViaProxy(model, prompt.trim(), {
          duration: VIDEO_DURATION,
          aspectRatio: VIDEO_ASPECT,
        });
      } else if (model.kind === 'music' || model.kind === 'sfx') {
        url = await generateAudioViaProxy(model, prompt.trim(), AUDIO_SECONDS);
      } else {
        url = await generateSpeechViaProxy(model, prompt.trim(), voice.trim() || 'alloy');
      }
      if (model.kind === 'image') {
        localArtId = addGeneration({
          prompt: prompt.trim(),
          modelId: model.api_id,
          rating: model.rating,
          kind: 'image',
          imageUrl: url,
          chargedY: effectivePrice ?? 0,
        }).id;
      }
      setMedia({
        kind: tool,
        url,
        model: studioModelLabel(model),
        chargedY: effectivePrice ?? 0,
        adult: model.rating === 'adult',
      });
      // Фон-сохранение результата в приватный user-uploads (TTL 7 дней).
      // Нужно и для видео: без строки user_files кнопка «Сохранить в галерею»
      // не знала бы, какой файл отправлять на модерацию.
      setSavedState({ status: 'saving' });
      try {
        const r = await fetch(url);
        if (!r.ok) throw new Error(`не удалось скачать результат (${r.status})`);
        const file = await uploadUserMedia(await r.blob(), {
          prompt: prompt.trim(),
          modelLabel: studioModelLabel(model),
          adult: model.rating === 'adult',
        });
        setSavedState({ status: 'saved', fileId: file.id });
        if (localArtId) setGenerationFileId(localArtId, file.id);
      } catch (e2) {
        setSavedState({
          status: 'error',
          msg: e2 instanceof Error ? e2.message : 'не сохранено',
        });
      }
    } catch (e) {
      setError(
        e instanceof ProxyPaymentError
          ? t.gen.notEnough(e.need)
          : providerErrorMessage(e, t.gen.unknownError),
      );
    } finally {
      setBusy(false);
      busyRef.current = false;
    }
  };

  /** Скачать результат: fetch+blob, иначе браузер откроет его в новой вкладке. */
  const downloadResult = async () => {
    if (!media) return;
    const ext = mediaExtension(media.kind, media.url);
    await downloadFile(media.url, `noyume-${media.kind}-${Date.now()}${ext}`);
  };

  /** Отправить уже сохранённый файл в публичную галерею (модерация). */
  const saveToGallery = async () => {
    if (!savedState.fileId || galleryState.status === 'pending' || galleryState.status === 'approved') {
      return;
    }
    setGalleryState({ status: 'pending' });
    try {
      const res = await requestGallery(savedState.fileId);
      setGalleryState({ status: res.status, note: res.note });
    } catch (e) {
      setGalleryState({
        status: 'idle',
        msg: e instanceof Error ? e.message : 'не удалось отправить',
      });
    }
  };

  const galleryBusy =
    savedState.status === 'saving' ||
    galleryState.status === 'pending' ||
    galleryState.status === 'approved';
  const galleryLabel =
    savedState.status === 'saving'
      ? t.gen.galleryPreparing
      : galleryState.status === 'pending'
        ? t.gen.galleryPending
        : galleryState.status === 'approved'
          ? t.gen.galleryApproved
          : galleryState.status === 'rejected'
            ? t.gen.galleryRetry
            : t.gen.gallerySave;

  const planInfo = PLANS[plan];
  const canRun =
    !busy &&
    Boolean(model) &&
    Boolean(prompt.trim()) &&
    effectivePrice !== null &&
    model?.health_status !== 'down';

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-24 pb-10">
      {/* Заголовок + тариф */}
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-bold text-white flex items-center gap-3">
            <Sparkles className="text-yume-400" size={28} />
            {t.gen.title}
          </h1>
          <p className="text-graphite-400 mt-2">{t.gen.subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 min-w-0">
          <span className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-graphite-900/60 px-3 py-2 text-xs text-graphite-300">
            <Wallet size={14} className="text-yume-400" />
            {t.gen.planLabel}: <strong className="text-white">{t.plans.items[plan].name}</strong>
            {planInfo.discount > 0 && (
              <span className="text-yume-300">−{discountPercent(plan)}%</span>
            )}
          </span>
          <span
            title={t.yume.genBalanceTitle}
            className="rounded-xl border border-yume-400/25 bg-yume-500/10 px-3 py-2 text-xs font-semibold text-yume-100"
          >
            ◆ {formatY(balance)} Y
          </span>
        </div>
      </div>

      {/* Текст — свободный чат с моделями */}
      <div className="mb-6">
        <FreeChat />
      </div>

      <div className="grid lg:grid-cols-[1fr_360px] gap-5 items-start">
        {/* ЛЕВО: инструменты + провайдеры */}
        <div className="space-y-4 min-w-0">
          <div className="rounded-2xl border border-white/10 bg-graphite-900/60 p-4">
            <div className="flex items-center gap-2 mb-3">
              <span className="text-[11px] font-bold uppercase tracking-wide text-graphite-500">
                {t.gen.tools}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {TOOLS.map(({ id, key, icon: Icon }) => (
                <button
                  key={id}
                  onClick={() => selectTool(id)}
                  className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-sm font-medium border transition-all ${
                    tool === id
                      ? 'border-yume-500 bg-yume-500/10 text-white'
                      : 'border-white/10 text-graphite-300 hover:border-white/25 hover:bg-white/5'
                  }`}
                >
                  <Icon size={15} />
                  {t.gen[key]}
                </button>
              ))}
            </div>
            {/* Правка фото — отдельный экран: здесь только генерация. */}
            <button
              onClick={() => navigate('edit')}
              className="mt-2 w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-sm font-medium border border-white/10 text-graphite-300 hover:text-white hover:border-yume-400/40 hover:bg-yume-500/10 transition-all"
            >
              <Pencil size={15} />
              {t.gen.edit.link}
            </button>
          </div>

          {loadError ? (
            <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
              <AlertCircle size={16} className="mt-0.5 shrink-0" />
              <span>{loadError}</span>
            </div>
          ) : (
            <ProviderBoard
              models={models}
              locked={locked}
              value={modelId}
              onChange={pickModel}
              plan={plan}
              toolKey={tool}
            />
          )}

          {/* Результат — под моделями, чтобы левая колонка не пустовала */}
          <div className="rounded-2xl border border-white/10 bg-graphite-900/60 p-5">
            <h2 className="text-sm font-semibold text-graphite-300 mb-3">{t.gen.result}</h2>
            {media ? (
              <div className="space-y-3">
                {media.kind === 'image' && (
                  <img
                    src={media.url}
                    alt="generated"
                    className="w-full rounded-xl border border-white/10"
                  />
                )}
                {media.kind === 'video' && (
                  <video src={media.url} controls className="w-full rounded-xl border border-white/10" />
                )}
                {media.kind === 'audio' && <audio src={media.url} controls className="w-full" />}
                <p className="text-xs text-graphite-400">
                  {media.model} ·{' '}
                  {media.chargedY > 0 ? `−${media.chargedY} Y` : t.gen.freeGift}
                  {savedState.status === 'saving' && (
                    <span className="ml-2 text-yume-300">· сохраняем…</span>
                  )}
                  {savedState.status === 'saved' && (
                    <span className="ml-2 text-green-300">· архив 7 дней ✓</span>
                  )}
                  {savedState.status === 'error' && (
                    <span className="ml-2 text-amber-300" title={savedState.msg}>
                      · не сохранено
                    </span>
                  )}
                  {galleryState.status === 'pending' && (
                    <span className="ml-2 text-yume-300">· {t.gen.galleryPending}</span>
                  )}
                  {galleryState.status === 'approved' && (
                    <span className="ml-2 text-green-300">· {t.gen.galleryApproved}</span>
                  )}
                  {galleryState.status === 'rejected' && (
                    <span className="ml-2 text-amber-300" title={galleryState.note ?? ''}>
                      · {t.gen.galleryRejected}
                    </span>
                  )}
                  {galleryState.msg && (
                    <span className="ml-2 text-amber-300">· {galleryState.msg}</span>
                  )}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => void downloadResult()}
                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-yume-400/40 bg-yume-500/10 px-3 py-2 text-xs font-medium text-yume-100 transition-all hover:bg-yume-500/20"
                  >
                    <Download size={13} />
                    {t.gen.download}
                  </button>
                  <button
                    onClick={() => void saveToGallery()}
                    disabled={!savedState.fileId || galleryBusy}
                    title={!savedState.fileId ? t.gen.galleryNeedFile : undefined}
                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-white/10 px-3 py-2 text-xs font-medium text-graphite-200 transition-all hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Images size={13} />
                    {galleryLabel}
                  </button>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={runGeneration}
                    disabled={!canRun}
                    className="flex-1 px-3 py-2 rounded-xl text-xs font-medium border border-yume-400/40 bg-yume-500/10 text-yume-100 hover:bg-yume-500/20 disabled:opacity-50 disabled:cursor-not-allowed transition-all inline-flex items-center justify-center gap-2"
                    title={t.gen.repeatHint}
                  >
                    <RefreshCw size={13} />
                    {t.gen.repeat}
                  </button>
                  <button
                    onClick={() => navigate('home')}
                    className="flex-1 px-3 py-2 rounded-xl text-xs font-medium border border-white/10 text-graphite-200 hover:bg-white/5 transition-all"
                  >
                    {t.gen.toFeed}
                  </button>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-white/15 p-6 text-center text-sm text-graphite-500">
                {busy ? t.gen.waiting : t.gen.empty}
              </div>
            )}
          </div>
        </div>

        {/* ПРАВО: параметры (закреплены при скролле) */}
        <div className="space-y-4 lg:sticky lg:top-20">
          <div className="rounded-2xl border border-white/10 bg-graphite-900/60 p-5 space-y-4">
            <div>
              <label className="block text-sm font-medium text-white mb-2">
                {tool === 'audio' && model?.kind === 'tts' ? t.gen.audioInput : t.gen.prompt}
              </label>
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                rows={4}
                placeholder={
                  tool === 'audio' && model?.kind === 'tts'
                    ? t.gen.audioInputHint
                    : t.gen.placeholderPrompt
                }
                className="w-full rounded-xl border border-white/10 bg-graphite-950/60 px-4 py-3 text-sm text-white placeholder:text-graphite-500 focus:outline-none focus:border-yume-500/60 resize-none"
              />
            </div>

            {/* Голос — только для озвучки */}
            {model?.kind === 'tts' && (
              <div>
                <label className="block text-sm font-medium text-white mb-2">{t.gen.voice}</label>
                <input
                  value={voice}
                  onChange={(e) => setVoice(e.target.value)}
                  placeholder="af_sky"
                  className="w-full rounded-xl border border-white/10 bg-graphite-950/60 px-4 py-3 text-sm text-white placeholder:text-graphite-500 focus:outline-none focus:border-yume-500/60"
                />
              </div>
            )}

            {/* Разрешение + соотношение — для картинок */}
            {model?.kind === 'image' && (
              <>
                <div>
                  <label className="block text-sm font-medium text-white mb-2">
                    {t.gen.resolution}
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {RESOLUTIONS.map((r) => (
                      <button
                        key={r.label}
                        onClick={() => setResolution(r.label)}
                        className={`px-2 py-2 rounded-lg text-xs font-medium border transition-all ${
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
                </div>
                <div>
                  <label className="block text-sm font-medium text-white mb-2">{t.gen.ratio}</label>
                  <div className="grid grid-cols-2 gap-2">
                    {RATIOS.map((r) => (
                      <button
                        key={r.label}
                        onClick={() => setRatio(r.label)}
                        className={`px-3 py-2 rounded-lg text-xs font-medium border transition-all ${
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
              </>
            )}

            {/* Цена до нажатия + кнопка */}
            <div className="rounded-xl border border-white/10 bg-graphite-950/40 p-3">
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="text-graphite-300">{t.gen.willCost}</span>
                <span className={freeImage ? 'text-emerald-300 font-bold' : 'text-yume-300 font-bold'}>
                  {freeImage
                    ? t.gen.freeGift
                    : priceY !== null
                      ? `◆ ${priceY} Y`
                      : quoteError
                        ? '— Y'
                        : '…'}
                </span>
              </div>
              <p className="text-[11px] text-graphite-500 mt-1">
                {t.gen.balance}: {formatY(balance)} Y
                {planInfo.discount > 0 && priceY !== null && (
                  <> · {t.gen.discountNote(discountPercent(plan))}</>
                )}
              </p>
              <button
                onClick={runGeneration}
                disabled={!canRun}
                className="mt-3 w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl font-semibold text-sm bg-yume-500 text-white hover:bg-yume-400 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
              >
                {busy ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : model?.kind === 'tts' ? (
                  <AudioLines size={16} />
                ) : model?.kind === 'video' ? (
                  <Film size={16} />
                ) : (
                  <ImagePlus size={16} />
                )}
                {busy
                  ? t.gen.generating
                  : model?.kind === 'tts'
                    ? t.gen.speak
                    : t.gen.generate}
              </button>
              {missing > 0 && !busy && (
                <p className="text-xs text-amber-300 mt-2">{t.gen.notEnough(missing)}</p>
              )}
              {quoteError && (
                <p className="text-xs text-amber-300 mt-2">
                  Не удалось узнать цену — попробуй другую модель.
                </p>
              )}
              {model?.health_status === 'down' && (
                <p className="text-xs text-red-300 mt-2">
                  Модель сейчас не отвечает — выбери другую.
                </p>
              )}
              {needsQuote && model?.kind === 'video' && (
                <p className="text-[11px] text-graphite-500 mt-2">
                  {VIDEO_DURATION} · {VIDEO_ASPECT} — цена по квоте провайдера
                </p>
              )}
            </div>

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
                <AlertCircle size={16} className="mt-0.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}
          </div>

        </div>
      </div>
    </div>
  );
}
