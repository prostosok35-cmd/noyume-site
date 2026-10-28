/**
 * Тихий автоповтор загрузки каталогов (AnyChars, часть 4: «каталог при
 * нагрузке сам повторяет попытку, не показывая ошибку и не сбрасывая
 * список»). Одна молчаливая повторная попытка после короткой паузы;
 * честная ошибка наружу — только если не спас и повтор.
 */

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * loadWithQuietRetry(load, pauseMs) — выполнить load; при сбое подождать
 * pauseMs и повторить ещё раз. Первый сбой бросается наружу, чтобы текст
 * ошибки был про первопричину (диагностика точнее).
 */
export async function loadWithQuietRetry<T>(
  load: () => Promise<T>,
  pauseMs = 1500,
): Promise<T> {
  let firstError: unknown;
  try {
    return await load();
  } catch (e) {
    firstError = e;
  }
  await delay(pauseMs);
  try {
    return await load();
  } catch {
    throw firstError;
  }
}
