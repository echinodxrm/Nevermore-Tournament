/**
 * callback_data inline-кнопок (SEC-13): только тип действия и непрозрачный id, никаких прав
 * и секретов. Права проверяются заново при каждом нажатии. Лимит Telegram — 64 байта.
 */
export const CALLBACK_ACTIONS = ['tl_t', 'tl_g', 'id_t', 'id_g', 'id_a', 'rp_t'] as const;
export type CallbackAction = (typeof CALLBACK_ACTIONS)[number];
export type CallbackPayload = { action: CallbackAction; id: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function encodeCallback(action: CallbackAction, id: string): string {
  if (!UUID.test(id)) throw new Error('callback id must be uuid');
  return `${action}:${id}`;
}

export function decodeCallback(data: string | undefined): CallbackPayload | null {
  if (!data || data.length > 64) return null;
  const [action, id, extra] = data.split(':');
  if (extra !== undefined || !action || !id) return null;
  if (!(CALLBACK_ACTIONS as readonly string[]).includes(action) || !UUID.test(id)) return null;
  return { action: action as CallbackAction, id };
}
