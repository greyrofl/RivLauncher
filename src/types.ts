export interface WikiSection {
  title: string;
  url: string;
  description?: string;
}

export interface NewsItem {
  title: string;
  url?: string;
  description?: string;
  date?: string;
  /** HTML-разметка новости с сайта (имеет приоритет над body). */
  html?: string;
  body?: string;
}

export interface PackAssets {
  sidebar_icon: string;
  main_logo: string;
  /** Один баннер в старом формате или список баннеров. */
  background_banner?: string | string[];
  /** Список баннеров. Если пуст или не указан — используется background_banner. */
  background_banners?: string[];
  /** Видеофон сборки. */
  background_video?: string;
  /** Широкий логотип для меню сборок. Фолбэк — main_logo. */
  wide_logo?: string;
}

export interface Addon {
  id: string;
  name: string;
  description?: string;
  author?: string;
  banner?: string;
  download_url: string;
}

/** Быстрое дополнение сборки: zip поверх корня minecraft (mods, config и т.д.). */
export interface PackPatch {
  id?: string;
  url: string;
  /** Меняется — патч применяется заново. */
  version?: string;
  /** Необязательная проверка SHA-1 архива. */
  sha1?: string;
  /** Файлы/папки относительно minecraft, которые удалить перед распаковкой. */
  remove?: string[];
}

export interface ServerPack {
  id: string;
  name: string;
  /** Описание сборки для меню «Все сборки». */
  description?: string;
  version: string;
  mc_version: string;
  modloader: string;
  /** Точная версия загрузчика (напр. "0.16.9" для Fabric). Для Fabric без версии используется latest. */
  modloader_version?: string;
  /** Адрес игрового сервера ("host" или "host:port"). Отсутствует → «Сезон закрыт». */
  server_ip?: string;
  download_url: string;
  assets: PackAssets;
  addons?: Addon[];
  /** Дополнения, применяемые при запуске игры. */
  patches?: PackPatch[];
  /**
   * Ключ ассета логотипа сборки в Discord Developer Portal (Rich Presence).
   * По умолчанию лаунчер использует `pack_<id>`.
   */
  rpc_asset?: string;
  /**
   * Идентификатор семейства. Сборки с одинаковым family отображаются как
   * одна иконка в левом баре; на странице появляется селектор версий.
   * Если поле отсутствует — сборка одиночная.
   */
  family?: string;
}

export interface LauncherConfig {
  launcher_name: string;
  launcher_version?: string;
  launcher_download_url?: string;
  /** Общий видеофон для всех сборок, если у сборки нет своего. */
  launcher_video?: string;
  /** Legacy-ключ, используется как последний фолбэк для видеофона. */
  site_video?: string;
  /** Временно скрытые разделы. Показываются только при явном true. */
  features?: { addons?: boolean; wiki?: boolean };
  /** Страница редактирования профиля на https://rivcraft.ru. */
  profile_edit_url?: string;
  /** Кнопки под активностью Discord RPC (до 2): [{ label, url }]. */
  rpc_buttons?: { label: string; url: string }[];
  wiki: WikiSection[];
  news?: NewsItem[];
  server_packs: ServerPack[];
  /**
   * Соцсети серверов-партнёров. Ключ — `socials_<группа>`, где группа — префикс
   * id сборки до первого "_" (наши серверы — riv, у них соцсети в SocialRail).
   * Значение — строка: `"yt", "ds", "tg", "vk", "сайт"` в фиксированном порядке,
   * через запятую (5-я позиция — вебсайт партнёра, плитка «Сайт»);
   * `none` без кавычек — плитку этой позиции не показывать.
   */
  [key: `socials_${string}`]: string;
}

/**
 * Представление семейства сборок в левом баре.
 * Одна иконка на семейство (или одиночную сборку).
 */
export interface SidebarItem {
  /** Уникальный ключ: family-идентификатор или id одиночной сборки. */
  familyKey: string;
  /** Пакет, чья иконка отображается (выбранная в семействе или первая). */
  pack: ServerPack;
  /** Все сборки в семействе (1 для одиночных). */
  members: ServerPack[];
  /** Выбрана ли какая-то сборка из этого семейства. */
  isSelected: boolean;
  /** Группа сервера — первая часть ID до первого '_'. */
  serverGroup: string;
}

export type PackStatus =
  | 'not_installed'
  | 'downloading'
  | 'installed'
  | 'running'
  | 'error';

export type ProgressStepStatus = 'done' | 'active' | 'pending';

export interface ProgressStep {
  name: string;
  status: ProgressStepStatus;
  percent?: number;
}

export interface DownloadProgress {
  bytes: number;
  total: number;
  percent: number;
  speed?: number;
  eta?: number;
  steps?: ProgressStep[];
}

export interface LaunchProgress {
  message: string;
  percent?: number;
  indeterminate?: boolean;
  steps?: ProgressStep[];
  speed?: number;
  eta?: number;
}

export type UpdateStatus = 'none' | 'patch' | 'minor' | 'major';

export interface PackState {
  status: PackStatus;
  progress?: DownloadProgress;
  launchProgress?: LaunchProgress;
  error?: string;
  updateAvailable?: boolean;
  /** Тип обновления: patch = опционально, minor/major = обязательно. */
  updateStatus?: UpdateStatus;
}

export type BackgroundMode = 'banner' | 'video';

/** Акцентный цвет: id пресета ('lime', 'yellow'...) или RGB строка ('132 204 22'). */
export type AccentId = string;

/** Цвет текста и значков на акцентных кнопках. Без значения — автоконтраст. */
export type AccentButtonTone = 'white' | 'black';

export interface CustomAccent {
  name: string;
  rgb: string;
  buttonTone?: AccentButtonTone;
}

export interface LauncherSettings {
  nickname: string;
  minMemory: number;
  maxMemory: number;
  showConsole: boolean;
  launchArgs: string;
  /** true только при первом запуске (settings.json ещё не существует). */
  firstLaunch?: boolean;
  /** Обучающий тур по лаунчеру уже показывался. */
  tourSeen?: boolean;
  /** Разовыйtur по скрытию сборок в меню коллекции показан. */
  packsTourSeen?: boolean;
  /** Каталог сборок; пусто — стандартный %APPDATA%\.riv_launcher\instances. */
  instancesDir?: string;
  /** Стартовое скрытие сборок уже применено. */
  defaultHiddenApplied?: boolean;
  accessToken?: string;
  clientToken?: string;
  accountId?: string;
  accountName?: string;
  /** API-токен Drasl для GET /user (первый вход и прочая статистика). */
  draslApiToken?: string;
  /** Настоящий Minecraft UUID из Drasl (player.uuid), отличается от account.id. */
  minecraftUuid?: string;
  installedAddons?: Record<string, string[]>;
  /** Установленные версии сборок: { packId: "2.3.0" }. */
  installedVersions?: Record<string, string>;
  /** Наиграно в каждой сборке по данным лаунчера: { packId: минуты }. */
  playtimeByPack?: Record<string, number>;
  /** id сборок, скрытых в левом баре. */
  hiddenPacks?: string[];
  /** Порядок иконок в левом баре (familyKey), задаётся перетаскиванием. */
  sidebarOrder?: string[];
  /** Скрыть разделители между группами серверов в левом баре. */
  hideSidebarDivider?: boolean;
  /** Что показывать в основной зоне: баннер или видео. */
  bgMode?: BackgroundMode;
  /** Акцентный цвет интерфейса. */
  accentColor?: AccentId;
  accentButtonTone?: AccentButtonTone;
  /** Пользовательские пресеты акцентных цветов. */
  customAccents?: CustomAccent[];
}

export interface Account {
  name: string;
  id: string;
  accessToken: string;
  clientToken: string;
}

export interface InstanceEntry {
  name: string;
  is_dir: boolean;
}

export interface AddonMod {
  relPath: string;
  fileName: string;
  enabled: boolean;
}
