export type DownloadResult = 'downloaded' | 'opened' | 'failed';

function guessExtension(url: string): string {
  try {
    const path = new URL(url).pathname;
    const match = path.match(/\.(jpe?g|png|webp|gif|avif)$/i);
    if (match) return match[0].toLowerCase();
  } catch {
    /* relative or invalid url — fall through to the default */
  }
  return '.jpg';
}

export function slugify(value: string): string {
  const slug = value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return slug || 'image';
}

export function buildFilename(base: string, index: number, url: string): string {
  return `${slugify(base)}-${String(index + 1).padStart(2, '0')}${guessExtension(url)}`;
}

/**
 * Saves a remote image to the user's device.
 * Falls back to opening the image in a new tab when the host blocks CORS reads,
 * so a download is never silently swallowed.
 */
export async function downloadImage(url: string, filename: string): Promise<DownloadResult> {
  if (!url) return 'failed';

  try {
    const response = await fetch(url, { mode: 'cors', credentials: 'omit' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
    return 'downloaded';
  } catch {
    try {
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      anchor.target = '_blank';
      anchor.rel = 'noopener';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      return 'opened';
    } catch {
      return 'failed';
    }
  }
}
