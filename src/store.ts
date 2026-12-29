import { create } from 'zustand';
import type {
  Account,
  AccentButtonTone,
  AccentId,
  BackgroundMode,
  LauncherConfig,
  ServerPack,
  PackState,
  DownloadProgress,
  LaunchProgress,
  LauncherSettings,
  SidebarItem,
} from './types';
import { api } from './api';
import { DEFAULT_ACCENT, applyAccent, getAccent } from './accents';
import { hasDevModeArg, removeDevModeArg } from './devMode';
import { pickPackBanner } from './packBanners';
import { compareSeason, seasonVersion } from './packSeason';

/**
 * Публичный конфиг — его грузят все игроки.
 */
const CONFIG_URL_DEFAULT = 'https://storage.yandexcloud.net/rivcraft-launcher-files-2026/data.txt';

/** Добавляет к адресу конфига метку времени для обхода кэша. */
function withCacheBust(url: string): string {
  return `${url}${url.includes('?') ? '&' : '?'}_t=${Date.now()}`;
}

function devConfigToken({ account, settings }: Pick<LauncherStore, 'account' | 'settings'>): string | undefined {
  if (!account || !hasDevModeArg(settings.launchArgs)) return undefined;
  return settings.draslApiToken?.trim() || undefined;
}

/** Статистика профиля с сервера. */
export interface AccountStats {
  firstJoin: string | null;
  /** Время игры с сервера в минутах (из ответа play-time в часах). */
  playtimeMinutes: number | null;
  description: string | null;
  /** Голоса игрока в текущем сезоне (поле из /drasl/api/v2/user). */
  votesInSeason: number | null;
}

interface LauncherStore {
  config: LauncherConfig | null;
  packs: ServerPack[];
  selectedPackId: string | null;
  selectedPackBanner: string | undefined;
  packStates: Record<string, PackState>;
  downloadingPackId: string | null;
  runningPackId: string | null;
  /** Момент фактического старта процесса Minecraft (мс); null, пока игра не запущена. */
  gameStartedAt: number | null;
  loading: boolean;
  error: string | null;
  settings: LauncherSettings;
  account: Account | null;
  loggingIn: boolean;
  authError: string | null;
  showSettings: boolean;
  showAccount: boolean;
  showCustomizeSkin: boolean;
  showAddons: boolean;
  showConsoleOverlay: boolean;
  showPacksMenu: boolean;
  /** Обучающий тур показывается прямо сейчас (в т.ч. повторный запуск из настроек). */
  showTour: boolean;
  /** Разовый подсказка по скрытию сборок в меню коллекции. */
  showPacksTour: boolean;
  /** Пауза активной загрузки сборки. */
  downloadPaused: boolean;
  bgMode: BackgroundMode;
  accent: AccentId;
  /** URL ассета → готовый asset://src из локального кэша. */
  assetSources: Record<string, string>;
  /** Все ассеты конфига загружены (или запрос завершился ошибкой). */
  assetCacheReady: boolean;
  rivCoins: number | null;
  accountStats: AccountStats;
  minecraftLogs: string[];
  devMode: boolean;
  sessionStart: number | null;
  /** Первый запуск: ещё не применялись стартовые настройки (скрытие чужих сборок, авто-RAM). */
  firstLaunch: boolean;
  launcherUpdate:
    | { available: boolean; version?: string; downloadUrl?: string; currentVersion?: string }
    | null;
  /**
   * Текущая версия лаунчера отличается от версии в конфиге. Остаётся true,
   * даже если пользователь закрыл окно обновления («Позже»): обучающий тур в
   * таком случае не запускаем, иначе его перекрывает плашка обновления.
   */
  launcherOutdated: boolean;

  setConfig: (config: LauncherConfig) => Promise<void>;
  selectPack: (id: string) => void;
  setPackState: (id: string, state: Partial<PackState>) => void;
  setDownloadProgress: (id: string, progress: DownloadProgress) => void;
  setLaunchProgress: (id: string, launchProgress: LaunchProgress) => void;
  setDownloadingPackId: (id: string | null) => void;
  setRunningPackId: (id: string | null) => void;
  setGameStartedAt: (timestamp: number | null) => void;
  fetchConfig: () => Promise<void>;
  getSelectedPack: () => ServerPack | null;
  getVisiblePacks: () => ServerPack[];
  getSidebarItems: () => SidebarItem[];
  getFamilyMembers: (pack: ServerPack) => ServerPack[];
  selectFamily: (familyKey: string) => void;
  loadSettings: () => Promise<void>;
  saveSettings: (s: LauncherSettings) => Promise<void>;
  login: (username: string, password: string) => Promise<boolean>;
  logout: () => Promise<void>;
  refreshAccount: () => Promise<void>;
  fetchRivCoins: () => Promise<void>;
  fetchAccountStats: () => Promise<void>;
  fetchPlayTime: () => Promise<void>;
  /** Добавить длительность текущей сессии (sessionStart) к статистике сборки. */
  addPackPlaytime: (packId: string) => Promise<void>;
  setShowSettings: (v: boolean) => void;
  setShowAccount: (v: boolean) => void;
  setShowCustomizeSkin: (v: boolean) => void;
  setShowAddons: (v: boolean) => void;
  markAddonInstalled: (instanceId: string, addonId: string) => Promise<void>;
  /** Снять отметку об аддоне (файлов больше нет — например, сборку переустановили). */
  unmarkAddonInstalled: (instanceId: string, addonId: string) => Promise<void>;
  /** Снять отметки обо всех аддонах сборки (её файлы удалены). */
  clearPackAddons: (instanceId: string) => Promise<void>;
  /**
   * Скачать аддон из конфига, распаковать в папку сборки и отметить установленным.
   * Используется и кнопкой в окне аддонов, и восстановлением аддонов после обновления сборки.
   */
  installAddon: (instanceId: string, addonId: string) => Promise<void>;
  setShowConsoleOverlay: (v: boolean) => void;
  setShowPacksMenu: (v: boolean) => void;
  /** Пометить обучающий тур как пройденный (больше не показывать). */
  markTourSeen: () => Promise<void>;
  /** Показать/скрыть обучающий тур. */
  setShowTour: (v: boolean) => void;
  /** Пройти обучение заново (кнопка в настройках). */
  restartTour: () => void;
  markPacksTourSeen: () => Promise<void>;
  setShowPacksTour: (v: boolean) => void;
  setDownloadPaused: (v: boolean) => void;
  setBgMode: (mode: BackgroundMode) => void;
  setAccent: (accent: AccentId, buttonTone?: AccentButtonTone) => void;
  setAssetSources: (sources: Record<string, string>) => void;
  setAssetSource: (url: string, src: string) => void;
  setAssetCacheReady: (ready: boolean) => void;
  togglePackHidden: (id: string) => void;
  /** Порядок иконок в левом баре (familyKey) после перетаскивания. */
  setSidebarOrder: (order: string[]) => void;
  /** Скрыть/показать разделители между группами серверов в левом баре. */
  setHideSidebarDivider: (v: boolean) => void;
  /**
   * Сбросить настройки к значениям по умолчанию: память, аргументы запуска,
   * консоль, внешний вид, скрытые сборки, порядок иконок. Аккаунт, установленные
   * сборки, аддоны и статистика не затрагиваются — это данные, а не настройки.
   */
  resetSettings: () => Promise<void>;
  addMinecraftLog: (line: string) => void;
  clearMinecraftLogs: () => void;
  setLauncherUpdate: (
    update: { available: boolean; version?: string; downloadUrl?: string; currentVersion?: string } | null,
  ) => void;
}

/**
 * Разбор ответа GET /drasl/api/v2/users/{uuid}/balance.
 *
 * Формат сервером пока не зафиксирован, поэтому принимаем и число, и строку с
 * числом, и объект с балансом в одном из привычных полей. Что не распознали —
 * возвращаем null, в интерфейсе это прочерк вместо цифры.
 */
function parseRivCoins(raw: unknown): number | null {
  const toNumber = (v: unknown): number | null => {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (typeof v === 'string' && v.trim() !== '') {
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    }
    return null;
  };

  const direct = toNumber(raw);
  if (direct !== null) return direct;

  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    const keys = ['balance', 'coins', 'rivCoins', 'riv_coins', 'amount', 'value'];
    for (const key of keys) {
      const n = toNumber(obj[key]);
      if (n !== null) return n;
    }
    // Ответ может быть завёрнут в конверт вида { data: ... }
    for (const key of ['data', 'result', 'user']) {
      if (obj[key] && typeof obj[key] === 'object') {
        const nested = parseRivCoins(obj[key]);
        if (nested !== null) return nested;
      }
    }
  }

  return null;
}

/**
 * Из ответа Drasl GET /user (или login) достаём дату создания игрока —
 * это и есть «первый вход на сервер». Игроков может быть несколько,
 * берём самый ранний createdAt.
 */
function parseFirstJoin(user: unknown): string | null {
  if (!user || typeof user !== 'object') return null;
  const players = (user as Record<string, unknown>).players;
  if (!Array.isArray(players)) return null;
  const dates = players
    .map((p) => {
      const created = (p as Record<string, unknown>)?.createdAt;
      return typeof created === 'string' ? created : null;
    })
    .filter((d): d is string => d !== null)
    .sort();
  return dates[0] ?? null;
}

function parseDescription(user: unknown): string | null {
  if (!user || typeof user !== 'object') return null;
  const desc = (user as Record<string, unknown>).description;
  return typeof desc === 'string' && desc.trim() !== '' ? desc.trim() : null;
}

/** Число из значения любого вида (number или строка с числом). */
function toNumberLike(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/**
 * «Голоса в сезоне» из профиля Drasl (GET /api/v2/user).
 *
 * Точное имя поля сервером пока не зафиксировано, поэтому берём любой ключ со
 * словом vote (votes, seasonVotes, votesThisSeason, ...) — как на верхнем уровне
 * профиля, так и у игрока в players[] (и внутри конвертов data/result/user).
 */
function parseVotesInSeason(user: unknown, depth = 0): number | null {
  if (depth > 3 || !user || typeof user !== 'object') return null;
  const obj = user as Record<string, unknown>;

  for (const [key, value] of Object.entries(obj)) {
    if (!/vote/i.test(key)) continue;
    const direct = toNumberLike(value);
    if (direct !== null) return direct;
    if (value && typeof value === 'object') {
      const nested = value as Record<string, unknown>;
      const num =
        toNumberLike(nested.season) ??
        toNumberLike(nested.count) ??
        toNumberLike(nested.total) ??
        toNumberLike(nested.value);
      if (num !== null) return num;
    }
  }

  for (const key of ['players', 'data', 'result', 'user']) {
    const nested = obj[key];
    if (Array.isArray(nested)) {
      for (const item of nested) {
        const n = parseVotesInSeason(item, depth + 1);
        if (n !== null) return n;
      }
    } else if (nested && typeof nested === 'object') {
      const n = parseVotesInSeason(nested, depth + 1);
      if (n !== null) return n;
    }
  }
  return null;
}

/** Баланс из профиля Drasl — поле balance на верхнем уровне. */
function parseBalanceFromProfile(profile: unknown): number | null {
  if (!profile || typeof profile !== 'object') return null;
  const b = (profile as Record<string, unknown>).balance;
  if (typeof b === 'number' && Number.isFinite(b)) return b;
  if (typeof b === 'string' && b.trim() !== '') {
    const n = Number(b);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

const DEFAULT_SETTINGS: LauncherSettings = {
  nickname: 'Player',
  minMemory: 1024,
  maxMemory: 4096,
  showConsole: false,
  launchArgs: '',
  hiddenPacks: [],
  bgMode: 'video',
  accentColor: DEFAULT_ACCENT,
  accentButtonTone: undefined,
};

/** Первая не скрытая сборка; если все скрыты — просто первая. */
function pickInitialPack(packs: ServerPack[], hidden?: string[]): ServerPack | undefined {
  return packs.find((p) => !hidden?.includes(p.id)) ?? packs[0];
}

/** Выбираем фон при входе на вкладку, а не при перерисовке или выборе превью в меню. */
function packSelection(pack: ServerPack | null | undefined, showPacksMenu = false) {
  return {
    selectedPackId: pack?.id ?? null,
    selectedPackBanner: pack && !showPacksMenu ? pickPackBanner(pack.assets) : undefined,
  };
}

/**
 * Сравнение версий в формате Major.Minor.Patch.
 * Возвращает: >0 если a>b, <0 если a<b, 0 если равны.
 */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const na = pa[i] || 0;
    const nb = pb[i] || 0;
    if (na !== nb) return na - nb;
  }
  return 0;
}

/**
 * Временный сбой авторизации (сеть, таймаут, перегрузка сервера), а не отказ
 * токена. Нужен, чтобы не разлогинивать игрока при недоступном сервере.
 */
export function isTransientAuthError(message: string): boolean {
  return (
    message.includes('Не удалось подключиться') ||
    message.includes('сервер не ответил вовремя') ||
    message.includes('Ошибка сервера авторизации') ||
    /\b(?:408|429|5\d\d)\b/.test(message) ||
    /timed?\s?out|timeout/i.test(message)
  );
}

/**
 * Статус обновления сборки.
 *  - 'none'         — версия совпадает или не установлена
 *  - 'patch'        — новый патч (опционально, можно зайти без обновы)
 *  - 'minor'        — новый минор (обязательное обновление)
 *  - 'major'        — новый мажор (обязательное обновление)
 */
type UpdateStatus = 'none' | 'patch' | 'minor' | 'major';

function getUpdateStatus(
  serverVersion: string,
  installedVersion: string | undefined,
): UpdateStatus {
  if (!installedVersion) return 'none';
  const diff = compareVersions(serverVersion, installedVersion);
  if (diff <= 0) return 'none';
  const s = serverVersion.split('.').map(Number);
  const i = installedVersion.split('.').map(Number);
  if ((s[0] || 0) !== (i[0] || 0)) return 'major';
  if ((s[1] || 0) !== (i[1] || 0)) return 'minor';
  return 'patch';
}

/**
 * Извлекает имя сервера из ID сборки.
 * Формат: `servername_остальной_текст` → `servername`.
 */
export function getServerGroup(packId: string): string {
  const idx = packId.indexOf('_');
  return idx > 0 ? packId.substring(0, idx) : packId;
}

/**
 * Группирует сборки по семействам для отображения в левом баре.
 * Одна иконка на семейство (или на одиночную сборку без family).
 */
function computeSidebarItems(
  packs: ServerPack[],
  selectedPackId: string | null,
  hiddenPacks?: string[],
  sidebarOrder?: string[],
): SidebarItem[] {
  const hidden = hiddenPacks || [];
  const visible = packs.filter((p) => !hidden.includes(p.id));

  const groups = new Map<string, ServerPack[]>();
  for (const pack of visible) {
    const key = pack.family || pack.id;
    const arr = groups.get(key);
    if (arr) arr.push(pack);
    else groups.set(key, [pack]);
  }

  const items: SidebarItem[] = [];
  for (const [key, members] of groups) {
    const selected = members.find((m) => m.id === selectedPackId);
    const representative = selected || members[0];
    items.push({
      familyKey: key,
      pack: representative,
      members,
      isSelected: members.some((m) => m.id === selectedPackId),
      serverGroup: getServerGroup(representative.id),
    });
  }

  // Пользовательский порядок иконок (перетаскивание). Незнакомые ключи —
  // в конце, стабильная сортировка сохраняет их исходный порядок.
  if (sidebarOrder && sidebarOrder.length > 0) {
    const pos = new Map(sidebarOrder.map((k, i) => [k, i]));
    const fallback = sidebarOrder.length;
    items.sort(
      (a, b) => (pos.get(a.familyKey) ?? fallback) - (pos.get(b.familyKey) ?? fallback),
    );
  }
  return items;
}

/** Все сборки в семействе (или [одиночная сборка], если family нет). */
function getFamilyMembers(packs: ServerPack[], pack: ServerPack): ServerPack[] {
  if (!pack.family) return [pack];
  return packs.filter((p) => p.family === pack.family);
}

/**
 * При первом запуске в левом баре остаётся только самая новая сборка Riv —
 * та, у которой в имени указана старшая версия сезона (`2.3 RIVCRAFT: ...`).
 * Остальные сборки видны только в меню «Все сборки».
 */
function computeDefaultHidden(packs: ServerPack[]): string[] {
  const rivPacks = packs.filter((p) => getServerGroup(p.id) === 'riv');
  const pool = rivPacks.length > 0 ? rivPacks : packs;
  if (pool.length === 0) return [];
  let latest = pool[0];
  for (const pack of pool.slice(1)) {
    if (compareSeason(seasonVersion(pack), seasonVersion(latest)) > 0) latest = pack;
  }
  const visibleFamily = latest.family || latest.id;
  return packs.filter((p) => (p.family || p.id) !== visibleFamily).map((p) => p.id);
}

/** Автоподбор памяти: ~50% от общего объёма, кратно 512 МБ, от 2 до 16 ГБ. */
export function recommendMaxMemory(totalMb: number): number {
  const half = Math.round(totalMb / 2 / 512) * 512;
  return Math.min(16384, Math.max(2048, half));
}

/**
 * Начало сессии, уже добавленное в статистику сборок. Один и тот же запуск
 * игры может закрываться несколько раз (выход из игры + закрытие лаунчера),
 * поэтому по этому значению не даём посчитать одну сессию дважды.
 */
let countedSessionStart: number | null = null;
let configRequestId = 0;

export const useLauncherStore = create<LauncherStore>((set, get) => ({
  config: null,
  packs: [],
  selectedPackId: null,
  selectedPackBanner: undefined,
  packStates: {},
  downloadingPackId: null,
  runningPackId: null,
  gameStartedAt: null,
  loading: false,
  error: null,
  settings: { ...DEFAULT_SETTINGS },
  firstLaunch: false,
  account: null,
  loggingIn: false,
  authError: null,
  showSettings: false,
  showAccount: false,
  showCustomizeSkin: false,
  showAddons: false,
  showConsoleOverlay: false,
  showPacksMenu: false,
  showTour: false,
  showPacksTour: false,
  downloadPaused: false,
  bgMode: 'banner',
  accent: DEFAULT_ACCENT,
  assetSources: {},
  assetCacheReady: false,
  // TODO: привязать к API сервера — сейчас заглушки
  rivCoins: null,
  accountStats: { firstJoin: null, playtimeMinutes: null, description: null, votesInSeason: null },
  minecraftLogs: [],
  devMode: false,
  sessionStart: null,
  launcherUpdate: null,
  launcherOutdated: false,

  setConfig: async (config) => {
    const prev = get();
    // Загружаем установленные версии из бэкенда (instances_meta.json)
    let installedVersions: Record<string, string> = {};
    try {
      installedVersions = await api.getAllInstalledVersions();
    } catch {}
    const newPackStates = { ...prev.packStates };
    for (const pack of config.server_packs) {
      const installed = installedVersions[pack.id];
      const updateStatus = getUpdateStatus(pack.version, installed);
      const existing = newPackStates[pack.id];
      newPackStates[pack.id] = {
        ...existing,
        status: existing?.status || (installed ? 'installed' : 'not_installed'),
        updateAvailable: updateStatus !== 'none',
        updateStatus,
      };
    }
    set({
      config,
      packs: config.server_packs,
      packStates: newPackStates,
      ...packSelection(pickInitialPack(config.server_packs, prev.settings.hiddenPacks), get().showPacksMenu),
    });
    // При первом получении конфига оставляем в левом баре только последнюю
    // сборку каждого сервера. Флаг хранится в настройках, поэтому сработает
    // и после обновления лаунчера поверх старой установки.
    if (!get().settings.defaultHiddenApplied) {
      const hiddenCur: string[] = get().settings.hiddenPacks ?? [];
      if (hiddenCur.length === 0) {
        const next = computeDefaultHidden(config.server_packs);
        if (next.length > 0) {
          get().saveSettings({
            ...get().settings,
            hiddenPacks: next,
            defaultHiddenApplied: true,
          });
          set({ firstLaunch: false });
          const initial = pickInitialPack(config.server_packs, next);
          if (initial) get().selectPack(initial.id);
        }
      } else {
        get().saveSettings({ ...get().settings, defaultHiddenApplied: true });
      }
    }
  },

  selectPack: (id) => {
    const state = get();
    if (id === state.selectedPackId) return;
    const pack = state.packs.find((p) => p.id === id);
    if (pack) set(packSelection(pack, state.showPacksMenu));
  },

  selectFamily: (familyKey: string) => {
    const state = get();
    const items = computeSidebarItems(
      state.packs,
      state.selectedPackId,
      state.settings.hiddenPacks,
      state.settings.sidebarOrder,
    );
    const item = items.find((i) => i.familyKey === familyKey);
    if (item && (item.pack.id !== state.selectedPackId || state.showPacksMenu)) {
      set({ ...packSelection(item.pack), showPacksMenu: false });
    }
  },

  setPackState: (id, state) =>
    set((prev) => ({
      packStates: {
        ...prev.packStates,
        [id]: {
          ...{ status: 'not_installed' as const },
          ...prev.packStates[id],
          ...state,
        },
      },
    })),

  setDownloadProgress: (id, progress) =>
    set((prev) => {
      const prevProgress = prev.packStates[id]?.progress;
      return {
        packStates: {
          ...prev.packStates,
          [id]: {
            ...prev.packStates[id],
            status: 'downloading',
            // Если в событии нет свежей скорости — держим последнюю измеренную,
            // иначе между выборами она мигает и исчезает.
            progress: {
              ...prevProgress,
              ...progress,
              speed: progress.speed ?? prevProgress?.speed,
              eta: progress.eta ?? prevProgress?.eta,
            },
          },
        },
      };
    }),

  setLaunchProgress: (id, launchProgress) =>
    set((prev) => ({
      packStates: {
        ...prev.packStates,
        [id]: {
          ...prev.packStates[id],
          status: 'running',
          launchProgress,
        },
      },
    })),

  setDownloadingPackId: (id) => set({ downloadingPackId: id }),
  // Смена запускаемой сборки сбрасывает отметку старта: она ставится только
  // по событию minecraft-started от Rust, а не в момент нажатия «Играть».
  setRunningPackId: (id) => set({ runningPackId: id, gameStartedAt: null }),
  setGameStartedAt: (timestamp) => set({ gameStartedAt: timestamp }),

  getSelectedPack: () => {
    const state = get();
    if (!state.selectedPackId) return null;
    return state.packs.find((p) => p.id === state.selectedPackId) || null;
  },

  getVisiblePacks: () => {
    const state = get();
    const hidden = state.settings.hiddenPacks || [];
    if (hidden.length === 0) return state.packs;
    return state.packs.filter((p) => !hidden.includes(p.id));
  },

  getSidebarItems: () => {
    const state = get();
    return computeSidebarItems(
      state.packs,
      state.selectedPackId,
      state.settings.hiddenPacks,
      state.settings.sidebarOrder,
    );
  },

  getFamilyMembers: (pack) => getFamilyMembers(get().packs, pack),

  loadSettings: async () => {
    try {
      const s = await api.loadSettings();
      // firstLaunch не должен попадать в settings и тем более записываться обратно
      const firstLaunch = (s as { firstLaunch?: boolean }).firstLaunch === true;
      const { firstLaunch: _firstLaunch, ...rest } = s as LauncherSettings;
      const settings = { ...DEFAULT_SETTINGS, ...rest };
      // На первом запуске подбираем память автоматически (~половина от объёма RAM)
      if (firstLaunch) {
        try {
          const totalMb = await api.getTotalMemoryMB();
          if (totalMb > 0) settings.maxMemory = recommendMaxMemory(totalMb);
        } catch {}
      }
      // Rust отдаёт bgMode пустой строкой, если настройка ещё не сохранялась
      const bgMode: BackgroundMode = settings.bgMode === 'banner' ? 'banner' : 'video';
      settings.bgMode = bgMode;
      // accentColor приходит из Rust так же — пустой строкой, а не undefined,
      // поэтому спред DEFAULT_SETTINGS её не подставит: нормализуем через getAccent
      const accent = getAccent(settings.accentColor).id;
      settings.accentColor = accent;
      applyAccent(accent, settings.accentButtonTone);
      set({ settings, bgMode, accent, firstLaunch });
      if (settings.accountName && settings.accessToken) {
        set({
          account: {
            name: settings.accountName,
            id: settings.accountId || '',
            accessToken: settings.accessToken,
            clientToken: settings.clientToken || '',
          },
        });
        void get().fetchAccountStats();
      }
      // Выбранная сборка не должна быть скрытой
      const state = get();
      const hidden = settings.hiddenPacks || [];
      if (state.selectedPackId && hidden.includes(state.selectedPackId)) {
        const firstVisible = state.packs.find((p) => !hidden.includes(p.id));
        if (firstVisible) state.selectPack(firstVisible.id);
      }
    } catch {}
  },

  saveSettings: async (s) => {
    const { account, settings: previousSettings, accent: previousAccent } = get();
    const accent = getAccent(s.accentColor).id;
    const merged: LauncherSettings = {
      ...s,
      accentColor: accent,
      accessToken: account?.accessToken || '',
      clientToken: account?.clientToken || '',
      accountId: account?.id || '',
      accountName: account?.name || '',
    };
    if (accent !== previousAccent || merged.accentButtonTone !== previousSettings.accentButtonTone) {
      applyAccent(accent, merged.accentButtonTone);
    }
    set({ settings: merged, accent });
    try {
      await api.saveSettings(merged);
    } catch {}
  },

  login: async (username, password) => {
    set({ loggingIn: true, authError: null });
    try {
      const res = await api.authenticate({ username, password });
      const profile = res.selectedProfile || res.availableProfiles?.[0];
      const account: Account = {
        name: profile?.name || username,
        id: profile?.id || res.user?.id || '',
        accessToken: res.accessToken,
        clientToken: res.clientToken,
      };
      set({ account, loggingIn: false });
      // Отдельный вход в Drasl API: minecraft-токен для него не годится.
      // Ответ уже содержит user, поэтому первый вход известен сразу.
      // Ошибка не критична — коины и запуск работают и без этого токена.
      // Выполняем в фоне: вход в аккаунт не должен ждать второй запрос
      // с тем же паролем (на сервере это повторная проверка хеша пароля).
      void (async () => {
        try {
          const res = (await api.draslLogin(username, password)) as {
            apiToken?: unknown;
            user?: unknown;
          };
          // Пока шёл запрос, пользователь мог выйти из аккаунта.
          if (get().account?.accessToken !== account.accessToken) return;
          if (typeof res.apiToken === 'string' && res.apiToken) {
            const draslApiToken = res.apiToken;
            const user = res.user as Record<string, unknown> | undefined;
            const players = user?.players;
            const firstPlayer = Array.isArray(players) && players.length > 0
              ? (players[0] as Record<string, unknown>)
              : undefined;
            const mcUuid = typeof firstPlayer?.uuid === 'string' ? firstPlayer.uuid : undefined;
            const loginBalance = parseBalanceFromProfile(res.user);
            set({
              accountStats: {
                ...get().accountStats,
                firstJoin: parseFirstJoin(res.user),
                description: parseDescription(res.user),
                votesInSeason: parseVotesInSeason(res.user),
              },
              ...(loginBalance !== null ? { rivCoins: loginBalance } : {}),
            });
            await get().saveSettings({
              ...get().settings,
              draslApiToken,
              ...(mcUuid ? { minecraftUuid: mcUuid } : {}),
            });
          }
        } catch {
          // Токен Drasl не критичен: коины и запуск работают и без него.
        }
        if (get().account?.accessToken !== account.accessToken) return;
        void get().fetchAccountStats();
      })();
      return true;
    } catch (e: any) {
      set({ authError: e?.message || String(e), loggingIn: false });
      return false;
    }
  },

  logout: async () => {
    const wasDevMode = get().devMode;
    set({
      account: null,
      rivCoins: null,
      accountStats: { firstJoin: null, playtimeMinutes: null, description: null, votesInSeason: null },
    });
    const saved = get().saveSettings({ ...get().settings, draslApiToken: '' });
    if (wasDevMode) void get().fetchConfig();
    await saved;
  },

  refreshAccount: async () => {
    const account = get().account;
    if (!account) return;
    try {
      const res = await api.refreshAccount({
        accessToken: account.accessToken,
        clientToken: account.clientToken,
      });
      const profile = res.selectedProfile || res.availableProfiles?.[0];
      const refreshed: Account = {
        name: profile?.name || account.name,
        id: profile?.id || account.id,
        accessToken: res.accessToken,
        clientToken: res.clientToken,
      };
      set({ account: refreshed });
      await get().saveSettings({ ...get().settings });
      void get().fetchAccountStats();
    } catch (e: any) {
      const message = e?.message || String(e);
      // При временном сбое сети или сервера (таймаут, обрыв, 5xx) не
      // разлогиниваем игрока: токен мог остаться валидным, а сессия
      // пропадёт из-за перегрузки сервера в пиковый день.
      if (isTransientAuthError(message)) return;
      await get().logout();
    }
  },

  fetchRivCoins: async () => {
    const mcUuid = get().settings.minecraftUuid || get().account?.id || '';
    if (!mcUuid) {
      set({ rivCoins: null });
      return;
    }
    const apiToken = get().settings.draslApiToken || '';
    try {
      const raw = await api.fetchRivCoins({ uuid: mcUuid, apiToken });
      set({ rivCoins: parseRivCoins(raw) });
    } catch {
      set({ rivCoins: null });
    }
  },

  fetchAccountStats: async () => {
    const token = get().settings.draslApiToken;
    if (!token) return;
    try {
      const profile = await api.fetchAccountStats(token);
      const description = parseDescription(profile);
      const firstJoin = parseFirstJoin(profile);
      const balance = parseBalanceFromProfile(profile);
      const votesInSeason = parseVotesInSeason(profile);
      const state = get();
      // Сохраняем Drasl user UUID ( topLevel uuid из профиля)
      const p = profile as Record<string, unknown> | undefined;
      const draslUuid = p && typeof p.uuid === 'string' ? p.uuid : undefined;
      if (draslUuid && draslUuid !== state.settings.minecraftUuid) {
        await get().saveSettings({ ...state.settings, minecraftUuid: draslUuid });
      }
      set({
        accountStats: { ...state.accountStats, firstJoin, description, votesInSeason },
        ...(balance !== null ? { rivCoins: balance } : {}),
      });
      void get().fetchPlayTime();
    } catch {
      // Статистика не критична: профиль останется с прошлыми значениями.
    }
  },

  fetchPlayTime: async () => {
    const token = get().settings.draslApiToken;
    const uuid = get().settings.minecraftUuid || get().account?.id || '';
    if (!token || !uuid) return;
    try {
      const raw = await api.fetchPlayTime({ apiToken: token, uuid });
      // Сервер отдаёт время игры в часах: число или объект с playTime.
      let hours: number | null = null;
      if (typeof raw === 'number' && Number.isFinite(raw)) {
        hours = raw;
      } else if (raw && typeof raw === 'object') {
        const obj = raw as Record<string, unknown>;
        const pt = obj.playTime ?? obj.play_time;
        if (typeof pt === 'number' && Number.isFinite(pt)) hours = pt;
        else if (typeof pt === 'string' && pt.trim() !== '') {
          const n = Number(pt);
          if (Number.isFinite(n)) hours = n;
        }
      } else if (typeof raw === 'string' && raw.trim() !== '') {
        const n = Number(raw);
        if (Number.isFinite(n)) hours = n;
      }
      if (hours !== null) {
        set({ accountStats: { ...get().accountStats, playtimeMinutes: Math.round(hours * 60) } });
      }
    } catch {
      // Сервер может не поддерживать play-time — оставляем прошлое значение.
    }
  },

  /**
   * Локальная статистика «сколько наиграно в этой сборке» (минуты).
   * Считается по текущей сессии (sessionStart) и хранится в настройках —
   * на сервер это не отправляется, поэтому работает и для партнёрских сборок.
   */
  addPackPlaytime: async (packId) => {
    // start читаем до первого await: сессию могли успеть посчитать параллельно
    const start = get().sessionStart;
    if (!packId || !start) return;
    // Эту сессию уже посчитали (выход из игры + закрытие лаунчера и т.п.)
    if (countedSessionStart === start) return;
    const minutes = Math.round((Date.now() - start) / 60000);
    if (minutes <= 0) return;
    countedSessionStart = start;
    const current = get().settings.playtimeByPack || {};
    const next = { ...current, [packId]: (current[packId] || 0) + minutes };
    await get().saveSettings({ ...get().settings, playtimeByPack: next });
  },

  setShowSettings: (v) => set({ showSettings: v }),

  setShowAccount: (v) => set({ showAccount: v }),

  setShowCustomizeSkin: (v) => set({ showCustomizeSkin: v }),

  setShowAddons: (v) => set({ showAddons: v }),

  markAddonInstalled: async (instanceId, addonId) => {
    const current = get().settings.installedAddons || {};
    const list = current[instanceId] || [];
    if (list.includes(addonId)) return;
    const merged: LauncherSettings = {
      ...get().settings,
      installedAddons: { ...current, [instanceId]: [...list, addonId] },
    };
    set({ settings: merged });
    try {
      await api.saveSettings(merged);
    } catch {}
  },

  unmarkAddonInstalled: async (instanceId, addonId) => {
    const current = get().settings.installedAddons || {};
    const list = current[instanceId] || [];
    if (!list.includes(addonId)) return;
    const merged: LauncherSettings = {
      ...get().settings,
      installedAddons: { ...current, [instanceId]: list.filter((id) => id !== addonId) },
    };
    set({ settings: merged });
    try {
      await api.saveSettings(merged);
    } catch {}
  },

  clearPackAddons: async (instanceId) => {
    const current = get().settings.installedAddons || {};
    if (!(current[instanceId] || []).length) return;
    const next = { ...current };
    delete next[instanceId];
    const merged: LauncherSettings = { ...get().settings, installedAddons: next };
    set({ settings: merged });
    try {
      await api.saveSettings(merged);
    } catch {}
  },

  installAddon: async (instanceId, addonId) => {
    const state = get();
    const pack = state.packs.find((p) => p.id === instanceId);
    const addon = (pack?.addons || []).find((a) => a.id === addonId);
    if (!addon) throw new Error('Аддон не найден в конфигурации');
    const launcherDir = await api.getLauncherDir();
    const zipPath = `${launcherDir}\\temp\\addon-${addonId}.zip`;
    await api.downloadFile({ url: addon.download_url, destPath: zipPath });
    await api.extractAddon({ zipPath, instanceId, addonId });
    await state.markAddonInstalled(instanceId, addonId);
  },

  setShowConsoleOverlay: (v) => set({ showConsoleOverlay: v }),

  setShowPacksMenu: (v) => {
    const state = get();
    if (v === state.showPacksMenu) return;
    if (v) set({ showPacksMenu: true });
    else set({ ...packSelection(state.getSelectedPack()), showPacksMenu: false });
  },

  markTourSeen: async () => {
    const state = get();
    if (state.settings.tourSeen) return;
    await state.saveSettings({ ...state.settings, tourSeen: true });
  },

  setShowTour: (v) => set({ showTour: v }),

  markPacksTourSeen: async () => {
    const state = get();
    if (state.settings.packsTourSeen) return;
    await state.saveSettings({ ...state.settings, packsTourSeen: true });
  },

  setShowPacksTour: (v) => set({ showPacksTour: v }),

  setDownloadPaused: (v) => set({ downloadPaused: v }),

  restartTour: () => {
    // Тур снова считается непросмотренным: закроет игрок окно обучения или
    // перезапустит лаунчер — обучение покажется ещё раз.
    void get().saveSettings({ ...get().settings, tourSeen: false, packsTourSeen: false });
    set({ showTour: true, showPacksTour: false });
  },

  setBgMode: (mode) => {
    set({ bgMode: mode });
    get().saveSettings({ ...get().settings, bgMode: mode });
  },

  setAccent: (accent, buttonTone) => {
    void get().saveSettings({ ...get().settings, accentColor: accent, accentButtonTone: buttonTone });
  },

  setAssetSources: (sources) =>
    set((prev) => ({
      assetSources: { ...prev.assetSources, ...sources },
      assetCacheReady: true,
    })),

  setAssetSource: (url, src) =>
    set((prev) => ({ assetSources: { ...prev.assetSources, [url]: src } })),

  setAssetCacheReady: (ready) => set({ assetCacheReady: ready }),

  togglePackHidden: (id) => {
    const state = get();
    const hidden = state.settings.hiddenPacks || [];
    // Находим все packId того же семейства
    const pack = state.packs.find((p) => p.id === id);
    const familyKey = pack?.family || id;
    const familyIds = state.packs
      .filter((p) => (p.family || p.id) === familyKey)
      .map((p) => p.id);

    const anyFamilyHidden = familyIds.some((fid) => hidden.includes(fid));

    let next: string[];
    if (anyFamilyHidden) {
      // Показываем все паки семейства
      next = hidden.filter((p) => !familyIds.includes(p));
    } else {
      // Скрываем все паки семейства, но проверяем что хотя бы 1 пак останется видимым
      const visibleCount = state.packs.length - hidden.length;
      if (visibleCount <= familyIds.length) return; // все остальные уже скрыты
      next = [...hidden, ...familyIds.filter((fid) => !hidden.includes(fid))];
    }

    // Если скрыли выбранную сборку — переключаемся на первую видимую
    if (!anyFamilyHidden && state.selectedPackId && familyIds.includes(state.selectedPackId)) {
      const firstVisible = state.packs.find((p) => !next.includes(p.id));
      if (firstVisible) state.selectPack(firstVisible.id);
    }

    get().saveSettings({ ...state.settings, hiddenPacks: next });
  },

  setSidebarOrder: (order) => {
    get().saveSettings({ ...get().settings, sidebarOrder: order });
  },

  setHideSidebarDivider: (v) => {
    get().saveSettings({ ...get().settings, hideSidebarDivider: v });
  },

  resetSettings: async () => {
    const current = get().settings;
    // Данные, а не настройки: аккаунт, токены, установленные сборки/аддоны,
    // статистика и факт просмотра обучения остаются на месте.
    const next: LauncherSettings = {
      ...current,
      ...DEFAULT_SETTINGS,
      draslApiToken: current.draslApiToken,
      minecraftUuid: current.minecraftUuid,
      installedVersions: current.installedVersions,
      installedAddons: current.installedAddons,
      playtimeByPack: current.playtimeByPack,
      tourSeen: current.tourSeen,
      packsTourSeen: true,
      defaultHiddenApplied: true,
      instancesDir: current.instancesDir,
      // Как при первом запуске: в баре остаётся последняя сборка каждого сервера
      hiddenPacks: computeDefaultHidden(get().packs),
      sidebarOrder: [],
      hideSidebarDivider: false,
    };
    // Память тоже как при первом запуске — под размер системы
    try {
      const totalMb = await api.getTotalMemoryMB();
      if (totalMb > 0) next.maxMemory = recommendMaxMemory(totalMb);
    } catch {}
    set({ bgMode: 'video' });
    // Если выбранная сборка оказалась скрытой — переключаемся на первую видимую
    const hidden = next.hiddenPacks || [];
    const selectedId = get().selectedPackId;
    if (selectedId && hidden.includes(selectedId)) {
      const firstVisible = get().packs.find((p) => !hidden.includes(p.id));
      if (firstVisible) get().selectPack(firstVisible.id);
    }
    await get().saveSettings(next);
  },

  addMinecraftLog: (line) =>
    set((prev) => {
      const last = prev.minecraftLogs[prev.minecraftLogs.length - 1];
      if (last === line) return prev;
      const logs = [...prev.minecraftLogs, line];
      if (logs.length > 500) logs.splice(0, logs.length - 500);
      return { minecraftLogs: logs };
    }),

  clearMinecraftLogs: () => set({ minecraftLogs: [] }),

  setLauncherUpdate: (update) => set({ launcherUpdate: update }),

  fetchConfig: async () => {
    const requestId = ++configRequestId;
    const isCurrent = () => requestId === configRequestId;
    set({
      loading: true,
      error: null,
      ...(get().devMode && {
        devMode: false,
        config: null,
        packs: [],
        ...packSelection(undefined),
        launcherUpdate: null,
        launcherOutdated: false,
      }),
    });
    try {
      let config: LauncherConfig | undefined;
      const token = devConfigToken(get());
      if (token) {
        const result = await api.fetchDevConfig(token).catch(() => undefined);
        if (!isCurrent()) return;

        // За время ответа пользователь мог выйти из аккаунта или снять флаг.
        if (token === devConfigToken(get())) {
          if (result?.status === 'denied') {
            const settings = get().settings;
            const next = { ...settings, launchArgs: removeDevModeArg(settings.launchArgs) };
            set({ settings: next });
            try {
              // saveSettings из стора глотает ошибки. Здесь сохранение обязательно:
              // если флаг остался на диске, перезапуск зациклится.
              await api.saveSettings(next);
              if (!isCurrent()) return;
              await api.restartLauncher();
              return;
            } catch {
              console.warn('Не удалось сохранить обычный режим и перезапустить лаунчер.');
            }
          } else if (result?.status === 'allowed') {
            config = result.config;
          }
        }
      }

      const currentVersion = await api.getLauncherVersion();
      if (!isCurrent()) return;
      if (token !== devConfigToken(get())) config = undefined;
      const devMode = config !== undefined;
      config ??= await api.fetchConfig(withCacheBust(CONFIG_URL_DEFAULT));
      if (!isCurrent()) return;

      let launcherUpdate: {
        available: boolean;
        version?: string;
        downloadUrl?: string;
        currentVersion?: string;
      } | null = null;
      if (
        config.launcher_version &&
        config.launcher_download_url &&
        compareVersions(config.launcher_version, currentVersion) > 0
      ) {
        launcherUpdate = {
          available: true,
          version: config.launcher_version,
          downloadUrl: config.launcher_download_url,
          currentVersion,
        };
      }
      const state = get();
      set({
        config,
        packs: config.server_packs,
        ...packSelection(pickInitialPack(config.server_packs, state.settings.hiddenPacks), state.showPacksMenu),
        launcherUpdate,
        launcherOutdated: !!launcherUpdate?.available,
        devMode,
      });
      // По умолчанию скрыты все сборки, кроме последней в каждой группе.
      // Флагаем применение, даже если пользователь уже сам настроил видимость.
      if (!get().settings.defaultHiddenApplied) {
        const hiddenCur: string[] = get().settings.hiddenPacks ?? [];
        if (hiddenCur.length === 0) {
          const next = computeDefaultHidden(config.server_packs);
          if (next.length > 0) {
            get().saveSettings({
              ...get().settings,
              hiddenPacks: next,
              defaultHiddenApplied: true,
            });
            set({ firstLaunch: false });
            const initial = pickInitialPack(config.server_packs, next);
            if (initial) get().selectPack(initial.id);
          }
        } else {
          get().saveSettings({ ...get().settings, defaultHiddenApplied: true });
        }
      }
      for (const pack of config.server_packs) {
        const info = await api.getInstanceInfo(pack.id);
        const installedVersion = info.installed ? await api.getInstalledVersion(pack.id) : null;
        if (!isCurrent()) return;
        const updateStatus = getUpdateStatus(pack.version, installedVersion ?? undefined);
        set((prev) => ({
          packStates: {
            ...prev.packStates,
            [pack.id]: {
              ...prev.packStates[pack.id],
              status: info.installed ? 'installed' : 'not_installed',
              updateAvailable: updateStatus !== 'none',
              updateStatus,
            },
          },
        }));
      }
    } catch (error) {
      if (isCurrent()) set({ error: error instanceof Error ? error.message : String(error) });
    } finally {
      if (isCurrent()) set({ loading: false });
    }
  },
}));
