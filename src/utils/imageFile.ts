/**
 * Подготовка картинки к загрузке в Storage.
 *
 * Раньше файл целиком уходил в base64 в память и в JSON на сервер: фото с
 * телефона (8–40 МБ, 4000+ px) морозило вкладку и в худшем случае роняло её
 * в чёрный экран. Теперь картинка заранее ужимается до 1600 px по длинной
 * стороне и кодируется в WebP — сервер принимает ≤2 МБ и не давится телом
 * запроса.
 */

/** Больше этого — даже не пытаемся декодировать, говорим человеку понятно. */
const MAX_SOURCE_BYTES = 20 * 1024 * 1024;
/** Целевой размер после сжатия: сервер разрешает до 2 МБ. */
const TARGET_BYTES = 1.8 * 1024 * 1024;
/** Обложки и аватары: 1600 px достаточно, файл лёгкий. */
const MAX_SIDE = 1600;
/** Арты и обои в галерее: 2560 px, иначе 4K-поле теряет смысл. */
export const ART_MAX_SIDE = 2560;

export interface PreparedImage {
  /** data:image/webp;base64,… (или исходный gif, если он маленький). */
  dataUrl: string;
  contentType: string;
  fileName: string;
}

const ALLOWED = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

function extensionFor(name: string, contentType: string): string {
  const dot = name.lastIndexOf('.');
  if (dot > 0) return name.slice(dot);
  return contentType === 'image/png'
    ? '.png'
    : contentType === 'image/webp'
      ? '.webp'
      : contentType === 'image/gif'
        ? '.gif'
        : '.jpg';
}

async function decode(file: File): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file);
    } catch {
      /* Safari/старый формат — падаем на <img> */
    }
  }
  return await new Promise<HTMLImageElement>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Не удалось прочитать картинку — файл повреждён или это не изображение'));
    };
    img.src = url;
  });
}

function render(
  source: ImageBitmap | HTMLImageElement,
  side: number,
  quality: number,
): string {
  const width = 'width' in source ? source.width : 0;
  const height = 'height' in source ? source.height : 0;
  const scale = Math.min(1, side / Math.max(width, height || 1));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Браузер не дал canvas — попробуй другой браузер');
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/webp', quality);
}

/**
 * Готовит файл к загрузке. Бросает понятную ошибку вместо падения вкладки.
 *
 * maxSide — длинная сторона после сжатия: 1600 для обложек, 2560 для артов
 * (ART_MAX_SIDE). Качество всё равно подбирается так, чтобы влезть в лимит
 * сервера, поэтому 4K-исходник может ужаться сильнее, но не потеряет
 * разрешение до «обложки».
 */
export async function prepareImageUpload(
  file: File,
  options: { maxSide?: number } = {},
): Promise<PreparedImage> {
  if (!ALLOWED.has(file.type)) {
    throw new Error('Только PNG, JPEG, WebP или GIF');
  }
  if (file.size > MAX_SOURCE_BYTES) {
    throw new Error(`Файл больше ${Math.round(MAX_SOURCE_BYTES / 1024 / 1024)} МБ — сожми картинку`);
  }

  // Маленький GIF не трогаем: canvas убьёт анимацию.
  if (file.type === 'image/gif' && file.size <= TARGET_BYTES) {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Не удалось прочитать файл'));
      reader.readAsDataURL(file);
    });
    return { dataUrl, contentType: file.type, fileName: file.name };
  }

  const source = await decode(file);
  const maxSide = Math.max(512, Math.round(options.maxSide ?? MAX_SIDE));
  // Ступени вниз: сначала полный размер, потом 80% и 60% — качество падает
  // постепенно, а картинка не прыгает ниже разумного минимума.
  const steps: Array<[number, number]> = [
    [maxSide, 0.9],
    [Math.round(maxSide * 0.8), 0.8],
    [Math.round(maxSide * 0.6), 0.72],
  ];
  let dataUrl = '';
  for (const [side, quality] of steps) {
    dataUrl = render(source, side, quality);
    if (dataUrl.length <= TARGET_BYTES) break;
  }
  if ('close' in source) source.close();

  if (dataUrl.length > TARGET_BYTES) {
    throw new Error('Даже после сжатия файл больше 2 МБ — возьми картинку поменьше');
  }
  // WebP не поддержан — toDataURL вернёт PNG, его тип и сообщаем.
  const contentType = dataUrl.startsWith('data:image/png') ? 'image/png' : 'image/webp';
  const base = file.name.replace(/\.[^.]+$/, '');
  return {
    dataUrl,
    contentType,
    fileName: `${base}${extensionFor(file.name, contentType)}`,
  };
}
