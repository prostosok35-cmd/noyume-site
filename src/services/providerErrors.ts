/**
 * Классификация ошибок провайдера (ai-proxy / provider).
 * Цель: пользователь ВСЕГДА понимает, что сбой не по его вине:
 *  400 — плохо сам запрос (модерация/параметры) — можно попробовать переформулировать;
 *  404/410/429/5xx — модель или провайдер не работают либо перегружены — вина не пользователя.
 */

/** Сбой, который стоит один раз молча повторить (транзиентный сети/провайдера). */
export function isTransientError(message: string): boolean {
  return (/Provider error (429|5\d\d)/.test(message) ||
    // Пустой ответ часто транзиентный: reasoning-модель один раз не успела
    // вернуть текст. Повторяем один раз, как сетевой сбой.
    /пустой ответ|empty response/i.test(message) ||
    /Прокси недоступен|network|aborted|timeout|error sending request|http2 error|stream error|refused stream|connection reset|econnreset/i.test(
      message,
    ));
}

/** Перегрузка провайдера (AnyChars: честное «Высокая нагрузка» вместо голой ошибки). */
export function isOverloadError(message: string): boolean {
  return /\bProvider error 429\b|rate.?limit|overload|перегружен/i.test(message);
}

export function classifyProviderError(e: unknown): 'user' | 'provider' {
  const msg = e instanceof Error ? e.message : String(e);
  if (/\bProvider error 400\b|\bmoderation\b|\bмодерация\b/i.test(msg)) return 'user';
  if (isTransientError(msg)) return 'provider';
  // Прокси доступен, но пустой ответ — скорее всего тоже провайдер.
  if (/Empty response|Пустой ответ/i.test(msg)) return 'provider';
  return 'user';
}

/** Баланс провайдера исчерпан (402 / insufficient balance) — не вина пользователя. */
export function isProviderBillingError(message: string): boolean {
  return /\b402\b|insufficient .{0,20}balance|add credits|quota exceeded/i.test(message);
}

export function providerErrorMessage(e: unknown, fallback: string): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (isProviderBillingError(msg)) {
    return 'Модель временно недоступна: у провайдера закончился баланс. Это не твоя вина — токены вернулись, выбери другую модель.';
  }
  // Перегрузка: отдельный короткий честный текст (AnyChars 24.09).
  if (isOverloadError(msg)) {
    return 'Высокая нагрузка — модели сейчас много запросов. Это не твоя вина, токены вернулись: попробуй ещё раз через минуту или выбери другую модель.';
  }
  const kind = classifyProviderError(e);
  if (kind === 'provider') {
    // Никогда не показываем сырой текст провайдера: там IP, HTTP/2 streams
    // и адреса upstream — пользователю это ничего не объясняет.
    return 'Модель сейчас не отвечает — выбери другую или попробуй ещё раз через минуту. Токены вернулись.';
  }
  if (/Provider error 400/i.test(e instanceof Error ? e.message : '')) {
    return `Провайдер отклонил запрос (модерация или формат). Попробуй переформулировать сообщение — токены вернулись.`;
  }
  const raw = e instanceof Error ? e.message : '';
  // Технические хвосты (URL, IP, http2, fetch) в UI не нужны.
  if (!raw || /https?:\/\/|\b\d{1,3}(?:\.\d{1,3}){3}\b|http2|stream error|error sending request|fetch failed/i.test(raw)) {
    return fallback;
  }
  return raw;
}
