/** Внешние ссылки из конфига открываем только по HTTP(S). */
export function safeWebUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value.trim())) return undefined;
  try {
    const url = new URL(value);
    if (!url.username && !url.password) return url.href;
  } catch {}
  return undefined;
}

const ACCOUNT_LOGIN_URL = 'https://rivcraft.ru/web/login';

export function getProfileEditUrl(configured: unknown): string {
  const url = safeWebUrl(configured);
  // Не отправляем игрока входить в аккаунт на чужой сайт.
  return url && new URL(url).origin === 'https://rivcraft.ru' ? url : ACCOUNT_LOGIN_URL;
}
