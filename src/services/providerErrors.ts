/**
 * Классификация ошибок провайдера (ai-proxy / provider).
 * Цель: пользователь ВСЕГДА понимает, что сбой не по его вине:
 *  400 — плохо сам запрос (модерация/параметры) — можно попробовать переформулировать;
 *  404/410/429/5xx — модель или провайдер не работают либо перегружены — вина не пользователя.
 */

/** Сбой, который стоит один раз молча повторить (транзиентный сети/провайдера). */
export function isTransientError(message: string): boolean {
  return (/Provider error (429|5\d\d)/.test(message) ||
    /Прокси недоступен|network|aborted|timeout/i.test(message));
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

/** Единый текст для UI: не «запрос не удался», а «это не твоя вина». */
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
    const reason = e instanceof Error ? e.message : '';
    return `Сбой не в твоём запросе — модель или провайдер сейчас недоступны. Токены вернулись, попробуй позже или выбери другую модель.${reason ? ` (${reason})` : ''}`;
  }
  if (/Provider error 400/i.test(e instanceof Error ? e.message : '')) {
    return `Провайдер отклонил запрос (модерация или формат). Попробуй переформулировать сообщение — токены вернулись.`;
  }
  return e instanceof Error && e.message ? e.message : fallback;
}
