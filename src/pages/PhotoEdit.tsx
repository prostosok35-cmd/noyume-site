import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Download,
  Images,
  Loader2,
  Pencil,
  RefreshCw,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import { useYume } from '@/context/YumeContext';
import { useAdultMode } from '@/context/AdultModeContext';
import { useLang } from '@/context/LanguageContext';
import { useRouter } from '@/router/Router';
import {
  fetchStudioModels,
  generateImageEditViaProxy,
  priceForModel,
  ProxyPaymentError,
  studioModelLabel,
  visibleStudioModels,
  type StudioModel,
} from '@/services/aiModels';
import { addGeneration, setGenerationFileId } from '@/data/generations';
import { providerErrorMessage } from '@/services/providerErrors';
import { prepareImageUpload } from '@/utils/imageFile';
import { loadWithQuietRetry } from '@/services/silentRetry';
import { modelNote } from '@/constants/modelNotes';
import { downloadFile } from '@/utils/download';
import {
  requestGallery,
  uploadUserMedia,
  type GalleryStatusValue,
} from '@/services/userFiles';
import { PLANS, discountPercent, formatY, isModelAllowed } from '@/constants/economy';

/**
 * Отдельный экран правки фото. Референс сжимается на клиенте и уходит
 * data-URI; ai-proxy сам загружает его в File Store Problembo и подставляет
 * fileId. Y списывает ai-proxy до запроса и возвращает при сбое; клиентского
 * refund больше нет. Экран работает только с kind='image-edit'.
 */

interface Reference {
  dataUrl: string;
  name: string;
  bytes: number;
}

function downloadName(url: string): string {
  const ext = url.startsWith('data:image/jpeg')
    ? 'jpg'
    : url.startsWith('data:image/webp')
      ? 'webp'
      : 'png';
  return `edited-${Date.now()}.${ext}`;
}

export default function PhotoEdit() {
  const { balance, plan } = useYume();
  const { adult } = useAdultMode();
  const { t, lang } = useLang();
  const { navigate } = useRouter();

  const [rows, setRows] = useState<StudioModel[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [modelId, setModelId] = useState('');
  const [reference, setReference] = useState<Reference | null>(null);
  const [prompt, setPrompt] = useState('');
  const [nsfwStyle, setNsfwStyle] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ url: string; model: string; chargedY: number } | null>(
    null,
  );
  /** id сохранённой копии в приватном user-uploads — нужен для галереи. */
  const [savedFileId, setSavedFileId] = useState<string | null>(null);
  const [savingFile, setSavingFile] = useState(false);
  const [galleryState, setGalleryState] = useState<{
    status: 'idle' | GalleryStatusValue;
    note?: string | null;
    msg?: string;
  }>({ status: 'idle' });
  const fileRef = useRef<HTMLInputElement>(null);
  const busyRef = useRef(false);

  useEffect(() => {
    let alive = true;
    loadWithQuietRetry(() => fetchStudioModels(), 1500)
      .then((list) => {
        if (alive) setRows(list);
      })
      .catch((e) => {
        if (alive) setLoadError(e instanceof Error ? e.message : 'Ошибка загрузки моделей');
      });
    return () => {
      alive = false;
    };
  }, []);

  const editRows = useMemo(
    () => rows.filter((m) => m.kind === 'image-edit' && m.active),
    [rows],
  );
  const models = useMemo(
    () =>
      visibleStudioModels(rows, 'image-edit', adult).filter((m) =>
        isModelAllowed(m.tier, plan),
      ),
    [rows, adult, plan],
  );
  const hiddenAdult = editRows.filter((m) => m.rating === 'adult' && !adult).length;

  useEffect(() => {
    setModelId((cur) => {
      if (cur && models.some((m) => m.id === cur)) return cur;
      return (models.find((m) => m.health_status !== 'down') ?? models[0])?.id ?? '';
    });
  }, [models]);

  useEffect(() => {
    if (models.find((m) => m.id === modelId)?.api_id !== 'image-gpt-v3.7') {
      setNsfwStyle(false);
    }
  }, [modelId, models]);

  const model = models.find((m) => m.id === modelId);
  const priceY = model ? priceForModel(model, plan) : null;
  const missing = priceY !== null && balance < priceY ? priceY - balance : 0;
  const canRun =
    !busy &&
    Boolean(model) &&
    Boolean(reference) &&
    Boolean(prompt.trim()) &&
    priceY !== null;

  async function acceptFile(file: File) {
    setError(null);
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setError(t.gen.edit.badType);
      return;
    }
    try {
      const prepared = await prepareImageUpload(file, { maxSide: 1600 });
      setReference({
        dataUrl: prepared.dataUrl,
        name: prepared.fileName || file.name,
        bytes: file.size,
      });
      setResult(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : t.gen.unknownError);
    }
  }

  const runEdit = async () => {
    if (!model || !reference || !prompt.trim() || priceY === null || busyRef.current) return;
    setError(null);
    setSavedFileId(null);
    setGalleryState({ status: 'idle' });
    setBusy(true);
    busyRef.current = true;
    try {
      const url = await generateImageEditViaProxy(
        model,
        prompt.trim(),
        reference.dataUrl,
        model.api_id === 'image-gpt-v3.7' && nsfwStyle ? 'nsfw' : undefined,
      );
      setResult({ url, model: studioModelLabel(model), chargedY: priceY });
      const localArt = addGeneration({
        prompt: prompt.trim(),
        modelId: model.api_id,
        rating: model.rating,
        kind: 'image',
        imageUrl: url,
        chargedY: priceY,
      });
      // Копия в приватном user-uploads: по ней работает модерация галереи.
      setSavingFile(true);
      try {
        const file = await fetch(url);
        if (!file.ok) throw new Error(`не удалось сохранить результат (${file.status})`);
        const row = await uploadUserMedia(await file.blob(), {
          prompt: prompt.trim(),
          modelLabel: studioModelLabel(model),
          adult: model.rating === 'adult',
        });
        setSavedFileId(row.id);
        setGenerationFileId(localArt.id, row.id);
      } catch (e2) {
        setError(e2 instanceof Error ? e2.message : t.gen.unknownError);
      } finally {
        setSavingFile(false);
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

  const saveToGallery = async () => {
    if (!savedFileId || galleryState.status === 'pending' || galleryState.status === 'approved') {
      return;
    }
    setGalleryState({ status: 'pending' });
    try {
      const res = await requestGallery(savedFileId);
      setGalleryState({ status: res.status, note: res.note });
    } catch (e) {
      setGalleryState({
        status: 'idle',
        msg: e instanceof Error ? e.message : 'не удалось отправить',
      });
    }
  };

  const galleryBusy =
    savingFile || galleryState.status === 'pending' || galleryState.status === 'approved';
  const galleryLabel = savingFile
    ? t.gen.galleryPreparing
    : galleryState.status === 'pending'
      ? t.gen.galleryPending
      : galleryState.status === 'approved'
        ? t.gen.galleryApproved
        : galleryState.status === 'rejected'
          ? t.gen.galleryRetry
          : t.gen.gallerySave;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-24 pb-10">
      <button
        onClick={() => navigate('generate')}
        className="inline-flex items-center gap-1.5 text-xs text-graphite-400 hover:text-white transition-colors"
      >
        <ArrowLeft size={14} />
        {t.gen.edit.back}
      </button>

      <div className="mt-4 mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-bold text-white flex items-center gap-3">
            <Pencil className="text-yume-400" size={28} />
            {t.gen.edit.title}
          </h1>
          <p className="text-graphite-400 mt-2 max-w-2xl">{t.gen.edit.subtitle}</p>
        </div>
        <span className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-graphite-900/60 px-3 py-2 text-xs text-graphite-300">
          <Wallet size={14} className="text-yume-400" />
          {t.gen.balance}: <strong className="text-white">◆ {formatY(balance)} Y</strong>
        </span>
      </div>

      <div className="grid lg:grid-cols-[1fr_360px] gap-5 items-start">
        {/* ЛЕВО: референс и результат */}
        <div className="space-y-4 min-w-0">
          <div className="rounded-2xl border border-white/10 bg-graphite-900/60 p-5">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="text-sm font-semibold text-graphite-300">{t.gen.edit.upload}</h2>
              {reference && (
                <button
                  onClick={() => {
                    setReference(null);
                    setResult(null);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] text-graphite-400 hover:text-red-300 transition-colors"
                >
                  <X size={12} />
                  {t.gen.edit.remove}
                </button>
              )}
            </div>

            {reference ? (
              <div className="space-y-3">
                <div className="relative min-h-[280px] rounded-xl border border-white/10 bg-graphite-950/60 overflow-hidden flex items-center justify-center">
                  <img
                    src={reference.dataUrl}
                    alt={reference.name}
                    className="max-h-[440px] w-auto max-w-full object-contain"
                  />
                </div>
                <div className="flex items-center gap-2 text-xs text-graphite-400">
                  <span className="truncate flex-1">{reference.name}</span>
                  <span className="shrink-0">{Math.max(1, Math.round(reference.bytes / 1024))} KB</span>
                  <button
                    onClick={() => fileRef.current?.click()}
                    className="shrink-0 px-2.5 py-1.5 rounded-lg border border-white/10 text-graphite-200 hover:bg-white/5 transition-colors"
                  >
                    {t.gen.edit.replace}
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const file = e.dataTransfer.files?.[0];
                  if (file) void acceptFile(file);
                }}
                className="w-full min-h-[280px] rounded-xl border border-dashed border-white/15 bg-graphite-950/40 hover:border-yume-400/40 hover:bg-yume-500/5 transition-all flex flex-col items-center justify-center gap-3 px-6 text-center group"
              >
                <span className="w-12 h-12 rounded-2xl border border-white/10 bg-graphite-900 flex items-center justify-center text-graphite-400 group-hover:text-yume-300 group-hover:border-yume-400/30 transition-colors">
                  <Upload size={20} />
                </span>
                <span className="text-sm font-medium text-white">{t.gen.edit.drop}</span>
                <span className="text-xs text-graphite-500">{t.gen.edit.uploadHint}</span>
              </button>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void acceptFile(file);
                e.target.value = '';
              }}
            />
          </div>

          <div className="rounded-2xl border border-white/10 bg-graphite-900/60 p-5">
            <h2 className="text-sm font-semibold text-graphite-300 mb-3">
              {t.gen.edit.result}
            </h2>
            {result ? (
              <div className="space-y-3">
                <div className="rounded-xl border border-white/10 bg-graphite-950/60 overflow-hidden flex items-center justify-center">
                  <img
                    src={result.url}
                    alt={t.gen.edit.result}
                    className="max-h-[520px] w-auto max-w-full object-contain"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => void downloadFile(result.url, downloadName(result.url))}
                    className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium border border-yume-400/40 bg-yume-500/10 text-yume-100 hover:bg-yume-500/20 transition-all"
                  >
                    <Download size={14} />
                    {t.gen.edit.download}
                  </button>
                  <button
                    onClick={() => void saveToGallery()}
                    disabled={!savedFileId || galleryBusy}
                    title={!savedFileId ? t.gen.galleryNeedFile : undefined}
                    className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium border border-white/10 text-graphite-200 hover:bg-white/5 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
                  >
                    <Images size={14} />
                    {galleryLabel}
                  </button>
                  <button
                    onClick={runEdit}
                    disabled={!canRun}
                    className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium border border-white/10 text-graphite-200 hover:bg-white/5 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
                  >
                    <RefreshCw size={14} />
                    {t.gen.edit.again}
                  </button>
                </div>
                <p className="text-xs text-graphite-400">
                  {result.model} · −{result.chargedY} Y · {t.gen.edit.savedFeed}
                  {galleryState.status === 'pending' && ` · ${t.gen.galleryPending}`}
                  {galleryState.status === 'approved' && ` · ${t.gen.galleryApproved}`}
                  {galleryState.status === 'rejected' && ` · ${t.gen.galleryRejected}`}
                  {galleryState.msg && ` · ${galleryState.msg}`}
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-white/15 p-8 text-center text-sm text-graphite-500">
                {busy ? t.gen.waiting : t.gen.edit.empty}
              </div>
            )}
          </div>
        </div>

        {/* ПРАВО: модель, промпт, цена */}
        <div className="space-y-4 lg:sticky lg:top-20">
          <div className="rounded-2xl border border-white/10 bg-graphite-900/60 p-5">
            <h2 className="text-sm font-semibold text-graphite-300 mb-3">
              {t.gen.edit.models}
            </h2>

            {loadError && (
              <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300">
                <AlertCircle size={14} className="mt-0.5 shrink-0" />
                <span>{loadError}</span>
              </div>
            )}

            {!loadError && models.length === 0 && (
              <div className="rounded-xl border border-dashed border-white/15 p-4 text-xs text-graphite-400 space-y-2">
                <p>{!adult && hiddenAdult > 0 ? t.gen.edit.needAdult : t.gen.edit.noModels}</p>
                {!adult && hiddenAdult > 0 && (
                  <button
                    onClick={() => navigate('settings')}
                    className="px-3 py-1.5 rounded-lg border border-yume-400/30 text-yume-200 hover:bg-yume-500/10 transition-colors"
                  >
                    {t.settings.title}
                  </button>
                )}
              </div>
            )}

            <div className="space-y-2">
              {models.map((m) => {
                const selected = m.id === modelId;
                const price = priceForModel(m, plan);
                const note = modelNote(m.api_id, lang);
                return (
                  <button
                    key={m.id}
                    onClick={() => setModelId(m.id)}
                    className={`w-full rounded-xl border p-3 text-left transition-all ${
                      selected
                        ? 'border-yume-400/50 bg-yume-500/10'
                        : 'border-white/10 hover:border-white/20 hover:bg-white/5'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span className="flex-1 text-sm font-medium text-white">
                        {studioModelLabel(m)}
                      </span>
                      {m.rating === 'adult' && (
                        <span className="text-[9px] font-bold px-1 py-0.5 rounded bg-red-500/80 text-white">
                          18+
                        </span>
                      )}
                      <span className="text-xs text-yume-300 font-semibold">◆ {price} Y</span>
                      {selected && <Check size={13} className="text-yume-300 shrink-0" />}
                    </div>
                    {note && <p className="mt-1 text-[11px] text-graphite-500">{note}</p>}
                  </button>
                );
              })}
            </div>

            {hiddenAdult > 0 && !adult && models.length > 0 && (
              <p className="mt-2 text-[11px] text-graphite-500">
                {t.gen.edit.hiddenAdult(hiddenAdult)}
              </p>
            )}
            {models.some((m) => m.health_status === 'down') && (
              <p className="mt-2 text-[11px] text-amber-300/90">{t.gen.edit.healthHint}</p>
            )}
            {PLANS[plan].discount > 0 && (
              <p className="mt-3 text-[11px] text-graphite-500">
                {t.gen.discountNote(discountPercent(plan))}
              </p>
            )}
          </div>

          <div className="rounded-2xl border border-white/10 bg-graphite-900/60 p-5 space-y-4">
            <div>
              <label className="block text-sm font-medium text-white mb-2">
                {t.gen.edit.prompt}
              </label>
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                rows={5}
                placeholder={t.gen.edit.promptHint}
                className="w-full rounded-xl border border-white/10 bg-graphite-950/60 px-4 py-3 text-sm text-white placeholder:text-graphite-500 focus:outline-none focus:border-yume-500/60 resize-none"
              />
            </div>

            {model?.api_id === 'image-gpt-v3.7' && (
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={nsfwStyle}
                  onChange={(e) => setNsfwStyle(e.target.checked)}
                  className="mt-0.5 accent-yume-500"
                />
                <span className="text-xs text-graphite-300">{t.gen.edit.styleNsfw}</span>
              </label>
            )}

            <div className="rounded-xl border border-white/10 bg-graphite-950/40 p-3">
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="text-graphite-300">{t.gen.willCost}</span>
                <span className="text-yume-300 font-bold">
                  {priceY !== null ? `◆ ${priceY} Y` : '— Y'}
                </span>
              </div>
              <p className="text-[11px] text-graphite-500 mt-1">
                {t.gen.balance}: {formatY(balance)} Y
                {PLANS[plan].discount > 0 && priceY !== null && (
                  <> · {t.gen.discountNote(discountPercent(plan))}</>
                )}
              </p>
              <button
                onClick={runEdit}
                disabled={!canRun}
                className="mt-3 w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl font-semibold text-sm bg-yume-500 text-white hover:bg-yume-400 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
              >
                {busy ? <Loader2 size={16} className="animate-spin" /> : <Pencil size={16} />}
                {busy ? t.gen.generating : t.gen.generate}
              </button>
              {missing > 0 && !busy && (
                <p className="text-xs text-amber-300 mt-2">{t.gen.notEnough(missing)}</p>
              )}
              {!reference && (
                <p className="text-[11px] text-graphite-500 mt-2">{t.gen.edit.needReference}</p>
              )}
              {reference && !prompt.trim() && (
                <p className="text-[11px] text-graphite-500 mt-2">{t.gen.edit.needPrompt}</p>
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
