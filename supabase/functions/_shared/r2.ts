/**
 * Минимальный S3-клиент для Cloudflare R2 на WebCrypto — без npm-зависимостей.
 *
 * Зачем свой: aws4fetch тянет лишний пакет, а нам нужны ровно три операции —
 * положить объект, удалить и подписать ссылку на чтение. Подпись SigV4
 * собирается здесь же, поэтому эндпоинт меняется одной переменной: тот же
 * код работает с Backblaze B2, Wasabi, MinIO и любым S3 (регион задаётся).
 *
 * Переменные окружения (секреты edge-functions):
 *   R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET,
 *   R2_PUBLIC_URL — и опционально R2_PRIVATE_BUCKET для закрытых файлов.
 *
 * Если R2_PRIVATE_BUCKET не задан, закрытые файлы пишутся в основной бакет,
 * но наружу выдаются только по подписанной ссылке. Это работает, только если
 * у основного бакета выключен Public Development URL: при включённом
 * публичном доступе ключ объекта читается и без подписи.
 */

const encoder = new TextEncoder();
const EMPTY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

/** Регион R2 всегда "auto"; для другого S3 поменяй здесь. */
const REGION = "auto";

export interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Публичный бакет: обложки, арты, превью. */
  bucket: string;
  /** Закрытый бакет; если не задан — используется основной. */
  privateBucket: string;
  /** База публичных ссылок без слэша на конце (r2.dev или свой домен). */
  publicUrl: string;
}

/** Deno в edge-function, process.env — при локальном прогоне из Node. */
function readEnv(name: string): string | undefined {
  const deno = (globalThis as { Deno?: { env: { get(key: string): string | undefined } } }).Deno;
  if (deno) return deno.env.get(name);
  const proc = (globalThis as { process?: { env: Record<string, string | undefined> } }).process;
  return proc?.env?.[name];
}

export function r2Config(): R2Config | null {
  const accountId = readEnv("R2_ACCOUNT_ID");
  const accessKeyId = readEnv("R2_ACCESS_KEY_ID");
  const secretAccessKey = readEnv("R2_SECRET_ACCESS_KEY");
  const bucket = readEnv("R2_BUCKET");
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) return null;
  return {
    accountId,
    accessKeyId,
    secretAccessKey,
    bucket,
    privateBucket: readEnv("R2_PRIVATE_BUCKET") || bucket,
    publicUrl: (readEnv("R2_PUBLIC_URL") || "").replace(/\/+$/, ""),
  };
}

export function r2Ready(): boolean {
  return r2Config() !== null;
}

function configOrThrow(): R2Config {
  const cfg = r2Config();
  if (!cfg) {
    throw new Error("R2 не настроен: нет R2_ACCOUNT_ID / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY / R2_BUCKET");
  }
  return cfg;
}

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function sha256(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === "string" ? encoder.encode(data) : data;
  return toHex(await crypto.subtle.digest("SHA-256", bytes));
}

async function hmac(key: Uint8Array, data: string): Promise<Uint8Array> {
  const imported = await crypto.subtle.importKey(
    "raw",
    // Uint8Array как BufferSource: копия нужна, потому что WebCrypto ждёт ArrayBuffer.
    key as unknown as BufferSource,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", imported, encoder.encode(data)));
}

async function signingKey(secret: string, dateStamp: string): Promise<Uint8Array> {
  const kDate = await hmac(encoder.encode(`AWS4${secret}`), dateStamp);
  const kRegion = await hmac(kDate, REGION);
  const kService = await hmac(kRegion, "s3");
  return hmac(kService, "aws4_request");
}

function now(): { stamp: string; date: string } {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  return { stamp, date: stamp.slice(0, 8) };
}

/** Ключ объекта → безопасный путь (кириллица и пробелы кодируются по сегментам). */
export function encodeKey(key: string): string {
  return key.split("/").map(encodeURIComponent).join("/");
}

function endpoint(cfg: R2Config): string {
  return `${cfg.accountId}.r2.cloudflarestorage.com`;
}

/** Сохранить объект. Бакет по умолчанию — публичный. */
export async function r2Put(
  key: string,
  bytes: Uint8Array,
  contentType: string,
  bucket?: string,
): Promise<void> {
  const cfg = configOrThrow();
  const host = endpoint(cfg);
  const target = bucket ?? cfg.bucket;
  const { stamp, date } = now();
  const payloadHash = await sha256(bytes);
  const canonicalUri = `/${target}/${encodeKey(key)}`;
  const canonicalHeaders =
    `host:${host}\n` + `x-amz-content-sha256:${payloadHash}\n` + `x-amz-date:${stamp}\n`;
  const signedHeaders = "host;x-amz-content-sha256;x-amz-date";
  const scope = `${date}/${REGION}/s3/aws4_request`;
  const canonicalRequest = ["PUT", canonicalUri, "", canonicalHeaders, signedHeaders, payloadHash].join("\n");
  const stringToSign = ["AWS4-HMAC-SHA256", stamp, scope, await sha256(canonicalRequest)].join("\n");
  const signature = toHex(await hmac(await signingKey(cfg.secretAccessKey, date), stringToSign));

  const res = await fetch(`https://${host}${canonicalUri}`, {
    method: "PUT",
    headers: {
      "content-type": contentType,
      "x-amz-date": stamp,
      "x-amz-content-sha256": payloadHash,
      authorization:
        `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${scope}, ` +
        `SignedHeaders=${signedHeaders}, Signature=${signature}`,
    },
    body: bytes as unknown as BodyInit,
  });
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 200);
    throw new Error(`R2: не удалось сохранить ${key} — HTTP ${res.status} ${detail}`.trim());
  }
}

/** Удалить объект. Отсутствующий объект — не ошибка (cron может опередить). */
export async function r2Delete(key: string, bucket?: string): Promise<void> {
  const cfg = configOrThrow();
  const host = endpoint(cfg);
  const target = bucket ?? cfg.bucket;
  const { stamp, date } = now();
  const canonicalUri = `/${target}/${encodeKey(key)}`;
  const canonicalHeaders =
    `host:${host}\n` + `x-amz-content-sha256:${EMPTY_SHA256}\n` + `x-amz-date:${stamp}\n`;
  const signedHeaders = "host;x-amz-content-sha256;x-amz-date";
  const scope = `${date}/${REGION}/s3/aws4_request`;
  const canonicalRequest = ["DELETE", canonicalUri, "", canonicalHeaders, signedHeaders, EMPTY_SHA256].join("\n");
  const stringToSign = ["AWS4-HMAC-SHA256", stamp, scope, await sha256(canonicalRequest)].join("\n");
  const signature = toHex(await hmac(await signingKey(cfg.secretAccessKey, date), stringToSign));

  const res = await fetch(`https://${host}${canonicalUri}`, {
    method: "DELETE",
    headers: {
      "x-amz-date": stamp,
      "x-amz-content-sha256": EMPTY_SHA256,
      authorization:
        `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${scope}, ` +
        `SignedHeaders=${signedHeaders}, Signature=${signature}`,
    },
  });
  if (!res.ok && res.status !== 404) {
    const detail = (await res.text().catch(() => "")).slice(0, 200);
    throw new Error(`R2: не удалось удалить ${key} — HTTP ${res.status} ${detail}`.trim());
  }
}

/**
 * Публичная ссылка на объект публичного бакета. Живёт, пока жив объект:
 * переименование файла = новая ссылка, поэтому ключи делаем случайными.
 */
export function r2PublicUrl(key: string): string {
  const cfg = configOrThrow();
  if (!cfg.publicUrl) throw new Error("R2_PUBLIC_URL не задан: публичные ссылки невозможны");
  return `${cfg.publicUrl}/${encodeKey(key)}`;
}

/** Подписанная ссылка на чтение закрытого объекта (максимум 7 суток в R2). */
export async function r2SignedUrl(
  key: string,
  expiresSeconds: number,
  bucket?: string,
): Promise<string> {
  const cfg = configOrThrow();
  const host = endpoint(cfg);
  const target = bucket ?? cfg.privateBucket;
  const { stamp, date } = now();
  const scope = `${date}/${REGION}/s3/aws4_request`;
  const canonicalUri = `/${target}/${encodeKey(key)}`;
  const expires = Math.min(Math.max(Math.floor(expiresSeconds), 60), 60 * 60 * 24 * 7);

  const canonicalQuery = [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", `${cfg.accessKeyId}/${scope}`],
    ["X-Amz-Date", stamp],
    ["X-Amz-Expires", String(expires)],
    ["X-Amz-SignedHeaders", "host"],
  ]
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .sort()
    .join("&");

  const canonicalRequest = [
    "GET",
    canonicalUri,
    canonicalQuery,
    `host:${host}\n`,
    "host",
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const stringToSign = ["AWS4-HMAC-SHA256", stamp, scope, await sha256(canonicalRequest)].join("\n");
  const signature = toHex(await hmac(await signingKey(cfg.secretAccessKey, date), stringToSign));

  return `https://${host}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}
