/**
 * Чат-движок. Заглушки (готовые реплики и статичный ростер) удалены:
 * реальные ответы идут через edge-function ai-proxy, а системный промпт-персона
 * хранится на сервере (таблица ai_settings, правит админ в Admin → AI Provider).
 *
 * Экономика та же, что у всего сайта: списание Y только через useYume().spend()
 * со стороны UI; при сбое запроса токены возвращаются через refund().
 */

/** Цена одного сообщения в Y (дневной бюджет 20 Y ≈ 20 сообщений). */
export const CHAT_MESSAGE_COST_Y = 1;

/** Лимит персиста одного диалога (ключ `yume:chat`). */
export const MAX_MESSAGES_PER_CHAT = 40;

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  at: string; // ISO
}
