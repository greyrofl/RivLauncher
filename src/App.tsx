import { useEffect, useRef } from 'react';
import { convertFileSrc } from '@tauri-apps/api/core';
import { useLauncherStore } from './store';
import { assetUrl, collectAssetUrls } from './assets';
import { getPackBanners } from './packBanners';
import { api } from './api';
import useDiscordRpc from './useDiscordRpc';
import Sidebar from './components/Sidebar';
import TopBar from './components/TopBar';
import MainContent from './components/MainContent';
import PacksMenu from './components/PacksMenu';
import SettingsModal from './components/SettingsModal';
import AccountModal from './components/AccountModal';
import CustomizeSkinModal from './components/CustomizeSkinModal';
import AddonsModal from './components/AddonsModal';
import ConsoleOverlay from './components/ConsoleOverlay';
import UpdateModal from './components/UpdateModal';
import OnboardingTour, { PACKS_TOUR_STEPS } from './components/OnboardingTour';
import { useDelayedUnmount } from './components/ui/useDelayedUnmount';

/* Длительность exit-анимаций оверлеев (согласована с index.css) */
const PACKS_MENU_EXIT_MS = 260;
const CONSOLE_EXIT_MS = 240;

/** Понятное описание кода выхода Minecraft. Код 1 — почти всегда краш (память/моды). */
function minecraftExitMessage(code: number): string {
  const base = `Minecraft exit code ${code}`;
  if (code === 1) {
    return `${base} — игра завершилась с ошибкой. Чаще всего это нехватка памяти: снизьте выделенный объём в настройках (или нажмите «Автоподбор») и запустите снова.`;
  }
  return base;
}

export default function App() {
  const fetchConfig = useLauncherStore((s) => s.fetchConfig);
  const loadSettings = useLauncherStore((s) => s.loadSettings);
  const setDownloadProgress = useLauncherStore((s) => s.setDownloadProgress);
  const setLaunchProgress = useLauncherStore((s) => s.setLaunchProgress);
  const setPackState = useLauncherStore((s) => s.setPackState);
  const addMinecraftLog = useLauncherStore((s) => s.addMinecraftLog);
  const selectedPackId = useLauncherStore((s) => s.selectedPackId);
  const showSettings = useLauncherStore((s) => s.showSettings);
  const showAccount = useLauncherStore((s) => s.showAccount);
  const showCustomizeSkin = useLauncherStore((s) => s.showCustomizeSkin);
  const showAddons = useLauncherStore((s) => s.showAddons);
  const addonsEnabled = useLauncherStore((s) => s.config?.features?.addons === true);
  const showConsoleOverlay = useLauncherStore((s) => s.showConsoleOverlay);
  const showPacksMenu = useLauncherStore((s) => s.showPacksMenu);
  const config = useLauncherStore((s) => s.config);
  const assetCacheReady = useLauncherStore((s) => s.assetCacheReady);
  const tourSeen = useLauncherStore((s) => !!s.settings.tourSeen);
  const showTour = useLauncherStore((s) => s.showTour);
  const setShowTour = useLauncherStore((s) => s.setShowTour);
  const showPacksTour = useLauncherStore((s) => s.showPacksTour);
  const setShowPacksTour = useLauncherStore((s) => s.setShowPacksTour);
  const packsTourSeen = useLauncherStore((s) => !!s.settings.packsTourSeen);
  const loading = useLauncherStore((s) => s.loading);
  const launcherOutdated = useLauncherStore((s) => s.launcherOutdated);
  const bootStarted = useRef(false);

  // Оверлеи держим смонтированными на время exit-анимации
  const packsMenuVisible = useDelayedUnmount(showPacksMenu, PACKS_MENU_EXIT_MS);
  const consoleVisible = useDelayedUnmount(showConsoleOverlay, CONSOLE_EXIT_MS);

  useDiscordRpc();

  // Обучающий тур: один раз, когда конфигурация загружена и главный экран готов.
  // Если версия лаунчера не последняя — не запускаем: тур перекрыла бы плашка
  // обновления (и её «Позже» тоже), поэтому обучение ждёт установки апдейта.
  useEffect(() => {
    if (tourSeen || showTour || loading || launcherOutdated) return;
    const id = useLauncherStore.getState().selectedPackId;
    if (!id) return;
    const t = setTimeout(() => setShowTour(true), 700);
    return () => clearTimeout(t);
  }, [tourSeen, showTour, loading, launcherOutdated, setShowTour]);

  const finishTour = () => {
    setShowTour(false);
    void useLauncherStore.getState().markTourSeen();
  };

  // Продолжение обучения: при первом открытии коллекции показываем,
  // что сборки можно скрывать.
  useEffect(() => {
    if (!showPacksMenu || !tourSeen || packsTourSeen || showTour || showPacksTour) return;
    const t = setTimeout(() => setShowPacksTour(true), 450);
    return () => clearTimeout(t);
  }, [showPacksMenu, tourSeen, packsTourSeen, showTour, showPacksTour, setShowPacksTour]);

  const finishPacksTour = () => {
    setShowPacksTour(false);
    void useLauncherStore.getState().markPacksTourSeen();
  };

  useEffect(() => {
    if (bootStarted.current) return;
    bootStarted.current = true;
    loadSettings().then(() => {
      fetchConfig();
      if (useLauncherStore.getState().account) {
        useLauncherStore.getState().refreshAccount();
      }
    });
  }, [fetchConfig, loadSettings]);

  // Ассеты качаются один раз в локальный кэш: при переключении сборок и после
  // перезапуска лаунчера картинки берутся с диска, а не ждут сети.
  useEffect(() => {
    if (!config) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    useLauncherStore.getState().setAssetCacheReady(false);

    void api.onAssetCacheUpdated(({ url, path }) => {
      if (!disposed) {
        useLauncherStore.getState().setAssetSource(url, convertFileSrc(path) + '?v=' + Date.now());
      }
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });

    // Сначала ждём только критичные картинки (логотип и баннер выбранной
    // сборки, иконки сайдбара), чтобы не держать весь лаунчер на загрузке
    // 70+ МБ баннеров всех сборок. Остальное догружается в фоне.
    const allUrls = collectAssetUrls(config);
    const storeState = useLauncherStore.getState();
    const selected = storeState.getSelectedPack();
    const critical = new Set<string>();
    if (selected) {
      const banner = storeState.selectedPackBanner ?? getPackBanners(selected.assets)[0];
      for (const value of [selected.assets.main_logo, selected.assets.wide_logo, banner]) {
        const url = assetUrl(value);
        if (url) critical.add(url);
      }
    }
    for (const pack of config.server_packs) {
      const url = assetUrl(pack.assets.sidebar_icon);
      if (url) critical.add(url);
    }
    const criticalUrls = allUrls.filter((url) => critical.has(url));
    const restUrls = allUrls.filter((url) => !critical.has(url));
    const toSources = (paths: Record<string, string>) => {
      const sources: Record<string, string> = {};
      for (const [url, path] of Object.entries(paths)) sources[url] = convertFileSrc(path);
      return sources;
    };
    const loadRemaining = () => {
      if (disposed || restUrls.length === 0) return;
      void api.prefetchAssets(restUrls)
        .then((paths) => {
          if (!disposed) useLauncherStore.getState().setAssetSources(toSources(paths));
        })
        .catch(() => {});
    };

    void api.prefetchAssets(criticalUrls)
      .then((paths) => {
        if (disposed) return;
        useLauncherStore.getState().setAssetSources(toSources(paths));
        loadRemaining();
      })
      .catch(() => {
        // Кэш недоступен — показываем удалённые URL как раньше.
        if (disposed) return;
        useLauncherStore.getState().setAssetCacheReady(true);
        loadRemaining();
      });

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [config]);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    api.onDownloadProgress((data) => {
      const dId = useLauncherStore.getState().downloadingPackId;
      if (dId) setDownloadProgress(dId, data);
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [setDownloadProgress]);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    api.onLaunchProgress((data) => {
      if (selectedPackId) setLaunchProgress(selectedPackId, data);
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [selectedPackId, setLaunchProgress]);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    api.onMinecraftOutput((data) => {
      addMinecraftLog(data);
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [addMinecraftLog]);

  useEffect(() => {
    const handler = () => {
      const rid = useLauncherStore.getState().runningPackId;
      if (rid) void useLauncherStore.getState().addPackPlaytime(rid);
      api.clearDiscordPresence().catch(() => {});
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, []);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    api.onMinecraftStarted(() => {
      const state = useLauncherStore.getState();
      state.setGameStartedAt(Date.now());
      if (state.settings.showConsole) {
        state.setShowConsoleOverlay(true);
      }
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    api.onMinecraftExit((code) => {
      const rid = useLauncherStore.getState().runningPackId;
      if (rid) {
        useLauncherStore.getState().setRunningPackId(null);
        if (code === 0) {
          setPackState(rid, { status: 'installed', launchProgress: undefined });
        } else {
          setPackState(rid, {
            status: 'error',
            launchProgress: undefined,
            error: minecraftExitMessage(code),
          });
        }
      }
      // Копим время в локальную статистику сборки
      if (rid) void useLauncherStore.getState().addPackPlaytime(rid);
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [setPackState]);

  return (
    <div className="h-screen w-screen flex bg-riv-dark overflow-hidden">
      <Sidebar />
      {/* TopBar позиционируется абсолютно поверх контента, PacksMenu — под ним */}
      <div className="flex-1 relative min-w-0 overflow-hidden">
        {config && !assetCacheReady ? (
          <div className="h-full flex flex-col items-center justify-center gap-3">
            <span className="w-10 h-10 rounded-full border-2 border-riv-border border-t-riv-accent animate-spin" />
            <span className="text-sm font-semibold text-riv-text-muted">Загрузка ассетов...</span>
          </div>
        ) : (
          <MainContent />
        )}
        {packsMenuVisible && assetCacheReady && <PacksMenu closing={!showPacksMenu} />}
        <TopBar />
      </div>
      {/* Модалки смонтированы всегда: Modal сам решает, когда скрываться,
          и держит exit-анимацию при закрытии */}
      <SettingsModal open={showSettings} />
      <AccountModal open={showAccount} />
      <CustomizeSkinModal open={showCustomizeSkin} />
      {addonsEnabled && <AddonsModal open={showAddons} />}
      {consoleVisible && <ConsoleOverlay closing={!showConsoleOverlay} />}
      <UpdateModal />
      <OnboardingTour open={showTour} onClose={finishTour} />
      <OnboardingTour open={showPacksTour} onClose={finishPacksTour} steps={PACKS_TOUR_STEPS} />
    </div>
  );
}
