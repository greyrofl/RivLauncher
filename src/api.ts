import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type {
  DownloadProgress,
  InstanceEntry,
  AddonMod,
  LauncherConfig,
  LauncherSettings,
  PackPatch,
} from './types';
import type { ProgressStep } from './types';

export interface LaunchProgressPayload {
  message: string;
  percent?: number;
  indeterminate?: boolean;
  steps?: ProgressStep[];
  speed?: number;
  eta?: number;
}

export interface InstanceInfo {
  installed: boolean;
  path?: string;
}

export interface LaunchResult {
  pid: number;
}

export type DevConfigResponse =
  | { status: 'allowed'; config: LauncherConfig }
  | { status: 'denied' | 'unavailable' };

export interface PlayerTextures {
  skinUrl?: string | null;
  capeUrl?: string | null;
  skinModel?: string | null;
}

export interface AuthProfile {
  id: string;
  name: string;
}

export interface AuthUser {
  id: string;
  properties?: { name: string; value: string }[];
}

export interface ServerStatus {
  online: boolean;
  players: number;
  maxPlayers: number;
  version?: string | null;
}

export interface AuthResponse {
  accessToken: string;
  clientToken: string;
  selectedProfile?: AuthProfile;
  availableProfiles?: AuthProfile[];
  user?: AuthUser;
}

export interface LaunchParams {
  instanceId: string;
  javaPath?: string;
  username?: string;
  accessToken?: string;
  uuid?: string;
  minMemory?: number;
  maxMemory?: number;
  launchArgs?: string;
  /** Fallback, если в инстансе нет mmc-pack.json */
  mcVersion?: string;
  /** "Forge" | "Fabric" */
  modloader?: string;
  /** Точная версия загрузчика; для Fabric допустим "latest" */
  loaderVersion?: string;
  /** Дополнения сборки (распаковываются в minecraft при запуске). */
  patches?: PackPatch[];
}

// Не даём более ранней записи настроек вернуть --git после его удаления.
let settingsSavePending = Promise.resolve();
function saveLauncherSettings(settings: LauncherSettings): Promise<void> {
  const save = settingsSavePending.then(() => invoke<void>('save_settings', { settings }));
  settingsSavePending = save.catch(() => {});
  return save;
}

export const api = {
  fetchConfig: (url: string) => invoke<LauncherConfig>('fetch_config', { url }),

  fetchDevConfig: (apiToken: string) =>
    invoke<DevConfigResponse>('fetch_dev_config', { apiToken }),

  restartLauncher: () => invoke<void>('restart_launcher'),

  // Формат ответа /balance не зафиксирован, поэтому тип unknown —
  // разбирает его parseRivCoins в store.ts
  fetchRivCoins: (params: { uuid: string; apiToken?: string }) =>
    invoke<unknown>('fetch_riv_coins', params),

  // Вход в Drasl API: ответ { apiToken, user } тоже разбирает store
  draslLogin: (username: string, password: string) =>
    invoke<unknown>('drasl_login', { username, password }),

  // GET /api/v2/user по Bearer-токену
  fetchAccountStats: (apiToken: string) =>
    invoke<unknown>('fetch_account_stats', { apiToken }),

  fetchPlayTime: (params: { apiToken: string; uuid: string }) =>
    invoke<unknown>('fetch_play_time', params),

  downloadFile: (params: { url: string; destPath: string }) =>
    invoke<string>('download_file', params),

  toggleDownloadPause: (destPath: string) =>
    invoke<boolean>('toggle_download_pause', { destPath }),

  cancelDownload: (destPath: string) =>
    invoke<void>('cancel_download', { destPath }),

  getInstancesDir: () => invoke<string>('get_instances_dir'),

  setInstancesDir: (path: string) =>
    invoke<string>('set_instances_dir', { newPath: path }),

  openPath: (path: string) => invoke<void>('open_path', { path }),

  deleteFile: (path: string) => invoke<void>('delete_file', { path }),

  deleteInstance: (instanceId: string) =>
    invoke<void>('delete_instance', { instanceId }),

  backupInstance: (instanceId: string) =>
    invoke<number>('backup_instance', { instanceId }),

  listInstanceEntries: (instanceId: string) =>
    invoke<InstanceEntry[]>('list_instance_entries', { instanceId }),

  backupSelected: (instanceId: string, items: string[]) =>
    invoke<number>('backup_selected', { instanceId, items }),

  restoreBackup: (instanceId: string) =>
    invoke<number>('restore_backup', { instanceId }),

  getInstalledVersion: (instanceId: string) =>
    invoke<string | null>('get_installed_version', { instanceId }),

  setInstalledVersion: (instanceId: string, version: string) =>
    invoke<void>('set_installed_version', { instanceId, version }),

  getAllInstalledVersions: () =>
    invoke<Record<string, string>>('get_all_installed_versions'),

  extractZip: (params: { zipPath: string; instanceId: string }) =>
    invoke<string>('extract_zip', params),

  extractAddon: (params: { zipPath: string; instanceId: string; addonId: string }) =>
    invoke<string>('extract_addon', params),

  getAddonMods: (instanceId: string, addonId: string) =>
    invoke<AddonMod[]>('get_addon_mods', { instanceId, addonId }),

  setAddonModEnabled: (instanceId: string, addonId: string, relPath: string, enabled: boolean) =>
    invoke<void>('set_addon_mod_enabled', { instanceId, addonId, relPath, enabled }),

  getLauncherDir: () => invoke<string>('get_launcher_dir'),

  getLauncherVersion: () => invoke<string>('get_launcher_version'),

  getTotalMemoryMB: () => invoke<number>('get_total_memory_mb'),

  installLauncherUpdate: (installerPath: string) =>
    invoke<void>('install_launcher_update', { installerPath }),

  getInstanceInfo: (instanceId: string) =>
    invoke<InstanceInfo>('get_instance_info', { instanceId }),

  loadSettings: () => invoke<Partial<LauncherSettings>>('load_settings'),

  saveSettings: saveLauncherSettings,

  authenticate: (params: {
    username: string;
    password: string;
    clientToken?: string;
  }) => invoke<AuthResponse>('authenticate', params),

  refreshAccount: (params: {
    accessToken: string;
    clientToken: string;
  }) => invoke<AuthResponse>('refresh_account', params),

  uploadSkin: (params: {
    accessToken: string;
    uuid: string;
    model?: string;
    fileBytes: number[];
  }) => invoke<void>('upload_skin', params),

  fetchPlayerTextures: (uuid: string) =>
    invoke<PlayerTextures>('fetch_player_textures', { uuid }),

  /** Загружает скин игрока с наших серверов в локальный конфиг Quick Skin. */
  applyQuickskinSkin: (params: { instanceId: string; uuid: string; force: boolean }) =>
    invoke<boolean>('apply_quickskin_skin', params),

  // Копирование скина с официального (лицензионного) аккаунта по нику.
  // Возвращает модель скина: "classic" | "slim".
  importOfficialSkin: (params: { accessToken: string; uuid: string; nickname: string }) =>
    invoke<string>('import_official_skin', params),

  launchMinecraft: (params: LaunchParams) =>
    invoke<LaunchResult>('launch_minecraft', { params }),

  pingServer: (serverIp: string) =>
    invoke<ServerStatus>('ping_server', { serverIp }),

  openExternal: (url: string) => invoke<void>('open_external', { url }),

  openInstanceFolder: (instanceId: string) =>
    invoke<void>('open_instance_folder', { instanceId }),

  openLauncherFolder: () => invoke<void>('open_launcher_folder'),

  // Discord Rich Presence: details = «статус • никнейм [• Devmode]»,
  // state = название сборки, startTimestamp — epoch-ms (таймер «elapsed»)
  setDiscordPresence: (params: {
    details: string;
    state?: string;
    startTimestamp?: number;
    /** Ключ ассета в Discord Developer Portal (логотип сборки). */
    largeImage?: string;
    /** Подпись картинки при наведении. */
    largeText?: string;
    /** Кнопки под активностью (до 2). */
    buttons?: { label: string; url: string }[];
  }) => invoke<void>('set_discord_presence', params),

  clearDiscordPresence: () => invoke<void>('clear_discord_presence'),

  // Кэш видеофонов: возвращает локальный путь к скачанному файлу
  // (докачивает при промахе). Фронт оборачивает его в convertFileSrc.
  getCachedVideo: (url: string) => invoke<string>('get_cached_video', { url }),

  // Предзагрузка картинок конфига: URL → локальный путь в asset_cache.
  prefetchAssets: (urls: string[]) =>
    invoke<Record<string, string>>('prefetch_assets', { urls }),

  onAssetCacheUpdated: (callback: (data: { url: string; path: string }) => void) =>
    listen<{ url: string; path: string }>('asset-cache-updated', (event) =>
      callback(event.payload),
    ),

  // Фоновая проверка свежести нашла новую версию видео — путь тот же,
  // фронт подменяет src с cache-buster'ом, чтобы перечитать файл
  onVideoCacheUpdated: (callback: (data: { url: string; path: string }) => void) =>
    listen<{ url: string; path: string }>('video-cache-updated', (event) =>
      callback(event.payload),
    ),

  onDownloadProgress: (callback: (data: DownloadProgress) => void) =>
    listen<DownloadProgress>('download-progress', (event) =>
      callback(event.payload),
    ),

  onLaunchProgress: (callback: (data: LaunchProgressPayload) => void) =>
    listen<LaunchProgressPayload>('launch-progress', (event) =>
      callback(event.payload),
    ),
  onMinecraftOutput: (callback: (data: string) => void) =>
    listen<string>('minecraft-output', (event) => callback(event.payload)),

  onMinecraftStarted: (callback: (pid: number) => void) =>
    listen<number>('minecraft-started', (event) => callback(event.payload)),

  onMinecraftExit: (callback: (code: number) => void) =>
    listen<number>('minecraft-exit', (event) => callback(event.payload)),
};
