/**
 * Чат-движок. Заглушки (готовые реплики и статичный ростер) удалены:
 * реальные ответы идут через edge-function ai-proxy, а системный промпт-персона
 * хранится на сервере (таблица ai_settings, правит админ в Admin → AI Provider).
 *
 * Экономика та же, что у всего сайта: Y списывает ai-proxy до вызова
 * провайдера, а при сбое возвращает по квитанции. Клиентских spend/refund
 * больше нет — их нельзя обойти из консоли.
 */

/** Базовая цена реплики в Y; реальная списывается по price_y выбранной модели. */
export const CHAT_MESSAGE_COST_Y = 1;

/** Лимит персиста одного диалога (ключ `yume:chat`). */
export const MAX_MESSAGES_PER_CHAT = 80;

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  at: string; // ISO
}
