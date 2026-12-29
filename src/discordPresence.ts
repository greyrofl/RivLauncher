import type { ServerPack } from './types';

export interface DiscordButton {
  label: string;
  url: string;
}

export interface DiscordPresenceInput {
  packs: ServerPack[];
  selectedPackId: string | null;
  downloadingPackId: string | null;
  runningPackId: string | null;
  /** Время фактического старта процесса Minecraft (мс), null пока игра запускается. */
  gameStartedAt: number | null;
  showPacksMenu: boolean;
  accountName?: string;
  devMode: boolean;
  /** Кнопки под активностью (до 2, из поля `rpc_buttons` конфига). */
  buttons?: DiscordButton[];
}

export interface DiscordPresence {
  details: string;
  state?: string;
  /** Epoch-мс, Rust переведёт в секунды для таймера Discord. */
  startTimestamp?: number;
  largeImage?: string;
  largeText?: string;
  buttons?: DiscordButton[];
}

/** Название сборки для Discord без ведущей версии: «2.3 RIVCRAFT…» → «RIVCRAFT…». */
export function packDisplayName(pack: Pick<ServerPack, 'name'> | undefined): string | undefined {
  if (!pack) return undefined;
  const stripped = pack.name.replace(/^v?\d+(?:\.\d+)*\s+/i, '').trim();
  return stripped || pack.name;
}

/** До 2 кнопок Discord: подпись 1–32 символа, ссылка только http(s). */
export function sanitizeDiscordButtons(buttons: DiscordButton[] | undefined): DiscordButton[] | undefined {
  if (!Array.isArray(buttons)) return undefined;
  const result: DiscordButton[] = [];
  for (const button of buttons) {
    const label = typeof button?.label === 'string' ? button.label.trim().slice(0, 32) : '';
    const url = typeof button?.url === 'string' ? button.url.trim() : '';
    if (!label || !/^https?:\/\//i.test(url)) continue;
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') continue;
    } catch {
      continue;
    }
    result.push({ label, url });
    if (result.length >= 2) break;
  }
  return result.length > 0 ? result : undefined;
}

/** Допустимые символы ключа ассета в Discord Developer Portal. */
export function sanitizeDiscordAssetKey(value: string): string {
  return value.replace(/[^A-Za-z0-9_]/g, '_');
}

/**
 * Ключ логотипа сборки в Discord. `rpc_asset` из конфига — это уже полный
 * ключ ассета (например, `pack_underforge`), иначе строим `pack_<id>`.
 */
export function packLogoAssetKey(pack: Pick<ServerPack, 'id' | 'rpc_asset'>): string {
  const custom = pack.rpc_asset?.trim();
  if (custom) return sanitizeDiscordAssetKey(custom);
  return `pack_${sanitizeDiscordAssetKey(pack.id)}`;
}

/**
 * Собирает данные плитки Discord Rich Presence.
 *
 * Оформление:
 *   В меню:      «В меню лаунчера • ник [• Devmode]» / «Страница сборки»
 *                или «Меню всех сборок»; слева стандартное лого лаунчера.
 *   Загрузка:    «Скачивает сборку • ник» / название сборки.
 *   Запуск:      «Запускает Minecraft • ник» / название сборки; лого сборки.
 *   В игре:      «Играет в Minecraft • ник [• Devmode]» / название сборки;
 *                слева лого сборки, таймер с момента старта процесса игры.
 */
export function buildDiscordPresence(input: DiscordPresenceInput): DiscordPresence {
  const runningPack = input.runningPackId
    ? input.packs.find((p) => p.id === input.runningPackId)
    : undefined;
  const downloadingPack = input.downloadingPackId
    ? input.packs.find((p) => p.id === input.downloadingPackId)
    : undefined;

  const launching = !!input.runningPackId && input.gameStartedAt === null;
  const inGame = !!input.runningPackId && input.gameStartedAt !== null;
  const downloading = !input.runningPackId && !!input.downloadingPackId;

  let status = 'В меню лаунчера';
  if (inGame) status = 'Играет в Minecraft';
  else if (launching) status = 'Запускает Minecraft';
  else if (downloading) status = 'Скачивает сборку';

  const lines = [status];
  if (input.accountName) lines.push(input.accountName);
  if (input.devMode) lines.push('Devmode');
  const details = lines.join(' • ');

  let state: string | undefined;
  if (inGame || launching) state = packDisplayName(runningPack);
  else if (downloading) state = packDisplayName(downloadingPack);
  else state = input.showPacksMenu ? 'Меню всех сборок' : 'Страница сборки';

  // Логотип сборки слева — при запуске и во время игры.
  // В меню и при скачивании остаётся стандартное лого приложения.
  const largeImage = runningPack ? packLogoAssetKey(runningPack) : undefined;
  const buttons = sanitizeDiscordButtons(input.buttons);

  return {
    details,
    state,
    startTimestamp: inGame && input.gameStartedAt ? input.gameStartedAt : undefined,
    largeImage,
    largeText: packDisplayName(runningPack),
    ...(buttons ? { buttons } : {}),
  };
}
