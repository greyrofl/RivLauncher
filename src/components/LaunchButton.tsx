import { useEffect, useRef, useState } from 'react';
import { useLauncherStore } from '../store';
import { api } from '../api';
import { CircularProgress, ProgressHoverCard } from './ProgressCard';
import Modal from './ui/Modal';
import { getPackRelease } from '../releaseDate';
import { normalizePatches } from '../patches';
import type { InstanceEntry } from '../types';

export default function LaunchButton() {
  const selectedPack = useLauncherStore((s) => s.getSelectedPack());
  const packStates = useLauncherStore((s) => s.packStates);
  const setPackState = useLauncherStore((s) => s.setPackState);
  const setDownloadingPackId = useLauncherStore((s) => s.setDownloadingPackId);
  const setRunningPackId = useLauncherStore((s) => s.setRunningPackId);
  const settings = useLauncherStore((s) => s.settings);
  const account = useLauncherStore((s) => s.account);
  const setShowAccount = useLauncherStore((s) => s.setShowAccount);
  const downloadPaused = useLauncherStore((s) => s.downloadPaused);
  const setDownloadPaused = useLauncherStore((s) => s.setDownloadPaused);
  const zipPathRef = useRef('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [updateMenuOpen, setUpdateMenuOpen] = useState(false);
  const [selectOpen, setSelectOpen] = useState(false);
  const [entries, setEntries] = useState<InstanceEntry[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [entriesLoading, setEntriesLoading] = useState(false);
  const [selectingError, setSelectingError] = useState<string | null>(null);
  // Показываем ошибку повторно после смены текста; сбрасывается на каждом новом событии
  const [errorHidden, setErrorHidden] = useState(false);

  const packState = selectedPack ? packStates[selectedPack.id] : null;

  useEffect(() => {
    setErrorHidden(false);
  }, [packState?.error]);

  const openSelect = async () => {
    if (!selectedPack) return;
    setUpdateMenuOpen(false);
    setSelectOpen(true);
    setEntriesLoading(true);
    setSelectingError(null);
    try {
      const list = await api.listInstanceEntries(selectedPack.id);
      setEntries(list);
      setSelected(new Set(list.map((e) => e.name)));
    } catch (e: any) {
      setSelectingError(e?.message || String(e));
    } finally {
      setEntriesLoading(false);
    }
  };

  const status = packState?.status || 'not_installed';
  const progress = packState?.progress?.percent ?? 0;
  const launchProgress = packState?.launchProgress;
  const updateStatus = packState?.updateStatus;
  const needsUpdate = status === 'installed' && !!packState?.updateAvailable;
  const isPatchUpdate = needsUpdate && updateStatus === 'patch';
  const isMajorUpdate = needsUpdate && (updateStatus === 'minor' || updateStatus === 'major');
  // В конфиге вместо ссылки может стоять дата релиза — тогда скачивания ещё нет.
  // Дата важнее статуса: даже если старая папка сборки осталась на диске,
  // показываем дату и не даём запускать/переустанавливать.
  const release = selectedPack ? getPackRelease(selectedPack.download_url) : null;
  const waitingForRelease = !!release;

  // Подпись статуса: меняется ключом, чтобы текст кроссфейдился при смене статуса
  const statusLabel = downloadPaused && status === 'downloading'
    ? 'Загрузка на паузе'
    : waitingForRelease && release
    ? `Выход сборки — ${release.label}`
    : status === 'installed' && isMajorUpdate && selectedPack
      ? `Требуется обновление до v${selectedPack.version}`
      : status === 'installed' && isPatchUpdate && selectedPack
      ? `Доступен патч v${selectedPack.version}`
      : status === 'installed' && !needsUpdate && selectedPack
      ? `Запуск с ${selectedPack.modloader} ${selectedPack.mc_version}`
      : status === 'not_installed'
      ? 'Сборка не установлена'
      : status === 'downloading'
      ? 'Загрузка...'
      : status === 'running'
      ? launchProgress?.message || 'Minecraft запущен'
      : status === 'error'
      ? `Ошибка: ${packState?.error || 'при установке'}`
      : '';

  const getButtonContent = () => {
    if (waitingForRelease && release) {
      return (
        <div className="flex items-center gap-2">
          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5" />
          </svg>
          <span className="tracking-wider">{release.label}</span>
        </div>
      );
    }
    switch (status) {
      case 'not_installed':
        return (
          <div className="flex items-center gap-2">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
            <span className="tracking-wider">СКАЧАТЬ</span>
          </div>
        );
      case 'downloading':
        return (
          <div className="flex items-center gap-3">
            <CircularProgress percent={progress} size={22} strokeWidth={3} className="text-riv-accent-text" />
            <span className="tabular-nums tracking-wider">{progress}%</span>
          </div>
        );
      case 'installed':
        if (isMajorUpdate) {
          return (
            <div className="flex items-center gap-2.5">
              <span className="tracking-wider">ОБНОВИТЬ</span>
            </div>
          );
        }
        if (isPatchUpdate) {
          return (
            <div className="flex items-center gap-2.5">
              <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                <path d="M8 5v14l11-7z" />
              </svg>
              <span className="tracking-wider">{account ? 'ИГРАТЬ' : 'ВОЙТИ'}</span>
            </div>
          );
        }
        return (
          <div className="flex items-center gap-2.5">
            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
              <path d="M8 5v14l11-7z" />
            </svg>
            <span className="tracking-wider">{account ? 'ИГРАТЬ' : 'ВОЙТИ'}</span>
          </div>
        );
      case 'running':
        return (
          <div className="flex items-center gap-2.5">
            {launchProgress ? (
              <>
                <CircularProgress
                  percent={launchProgress.percent}
                  indeterminate={launchProgress.indeterminate}
                  size={22}
                  strokeWidth={3}
                  className="text-green-400"
                />
                <span className="tracking-wider">
                  {launchProgress.percent != null && !launchProgress.indeterminate
                    ? `${launchProgress.percent}%`
                    : 'ПОДГОТОВКА...'}
                </span>
              </>
            ) : (
              <>
                <div className="w-2 h-2 rounded-full bg-green-400 animate-pulse" />
                <span className="tracking-wider">ИГРА ИДЕТ...</span>
              </>
            )}
          </div>
        );
      default:
        return (
          <div className="flex items-center gap-2">
            <svg className="w-5 h-5 text-red-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L4.082 16.5c-.77.833.192 2.5 1.732 2.5z" />
            </svg>
            <span>ОШИБКА</span>
          </div>
        );
    }
  };

  const installPack = async () => {
    if (!selectedPack) return;
    const launcherDir = await api.getLauncherDir();
    const zipPath = `${launcherDir}\\temp\\${selectedPack.id}.zip`;
    zipPathRef.current = zipPath;
    setDownloadPaused(false);
    const attemptInstall = async (retryLeft: number): Promise<void> => {
      if (retryLeft < 0) {
        throw new Error('Не удалось скачать и распаковать сборку после повторных попыток');
      }
      const downloadedPath = await api.downloadFile({
        url: selectedPack.download_url,
        destPath: zipPath,
      });
      try {
        await api.extractZip({
          zipPath: downloadedPath,
          instanceId: selectedPack.id,
        });
      } catch (e: any) {
        const msg = e?.message || String(e);
        const isZipIssue = /extract/i.test(msg) || /zip|header|END|архив/i.test(msg);
        if (isZipIssue) {
          await api.deleteFile(zipPath);
          return attemptInstall(retryLeft - 1);
        }
        throw e;
      }
    };
    await attemptInstall(3);
  };

  const togglePause = async () => {
    if (!zipPathRef.current) return;
    try {
      setDownloadPaused(await api.toggleDownloadPause(zipPathRef.current));
    } catch {
      // Команда недоступна — оставляем предыдущее состояние.
    }
  };

  const cancelInstall = async () => {
    if (!zipPathRef.current) return;
    try {
      await api.cancelDownload(zipPathRef.current);
    } catch {
      // Если отмена не дошла, загрузка всё равно завершится ошибкой.
    }
    setDownloadPaused(false);
  };

  const applyQuickskinDefaultSkin = async (packId: string, force: boolean) => {
    const acc = useLauncherStore.getState().account;
    if (!acc?.id) return;
    try {
      await Promise.race([
        api.applyQuickskinSkin({ instanceId: packId, uuid: acc.id, force }),
        new Promise<void>((resolve) => setTimeout(resolve, 5000)),
      ]);
    } catch {
      // Скин не должен мешать установке или запуску сборки.
    }
  };

  const launchPack = async () => {
    if (!selectedPack) return;
    if (!account) {
      setPackState(selectedPack.id, {
        status: 'error',
        error: 'Войдите в аккаунт, чтобы играть (нажмите на имя в шапке).',
      });
      setShowAccount(true);
      return;
    }
    const attemptLaunch = async (attemptsLeft: number): Promise<void> => {
      try {
        await api.launchMinecraft({
          instanceId: selectedPack.id,
          username: account.name,
          accessToken: account.accessToken,
          uuid: account.id,
          minMemory: settings.minMemory,
          maxMemory: settings.maxMemory,
          launchArgs: settings.launchArgs,
          mcVersion: selectedPack.mc_version,
          modloader: selectedPack.modloader,
          loaderVersion: selectedPack.modloader_version,
          patches: normalizePatches(selectedPack.patches),
        });
      } catch (e: any) {
        if (attemptsLeft > 1) {
          setPackState(selectedPack.id, {
            status: 'running',
            launchProgress: { message: `Ошибка запуска, пробуем снова... (${4 - attemptsLeft}/3)`, indeterminate: true },
          });
          return attemptLaunch(attemptsLeft - 1);
        }
        throw e;
      }
    };
    await attemptLaunch(3);
  };

  /**
   * Аддоны распаковываются в папку сборки, а обновление и переустановка её
   * удаляют. Ставим ранее отмеченные аддоны заново, иначе плашка «Установлен»
   * врала бы: файлов нет, а лаунчер считает аддон установленным.
   */
  const restoreAddons = async (label: string) => {
    if (!selectedPack) return;
    const store = useLauncherStore.getState();
    const addonIds = store.settings.installedAddons?.[selectedPack.id] || [];
    for (let i = 0; i < addonIds.length; i++) {
      setPackState(selectedPack.id, {
        status: 'running',
        launchProgress: {
          message: `${label}: аддоны ${i + 1}/${addonIds.length}...`,
          indeterminate: true,
        },
      });
      try {
        await store.installAddon(selectedPack.id, addonIds[i]);
      } catch (e) {
        // Не смогли вернуть аддон — снимаем отметку, чтобы его можно было поставить руками
        console.log('addon restore failed:', addonIds[i], e);
        await store.unmarkAddonInstalled(selectedPack.id, addonIds[i]);
      }
    }
  };

  const runUpdate = async (mode: 'clean' | 'auto' | 'selective') => {
    if (!selectedPack) return;
    setUpdateMenuOpen(false);
    const label =
      mode === 'clean'
        ? 'Чистое обновление'
        : mode === 'auto'
          ? 'Автоматический бекап'
          : 'Выборочный бекап';
    setPackState(selectedPack.id, {
      status: 'running',
      launchProgress: { message: `${label}: бекап...`, indeterminate: true },
    });
    setDownloadingPackId(selectedPack.id);
    try {
      if (mode === 'auto') {
        await api.backupInstance(selectedPack.id);
      } else if (mode === 'selective') {
        const items = [...selected].filter((n) => n);
        if (items.length === 0) {
          throw new Error('Не выбрано ни одного файла для сохранения');
        }
        await api.backupSelected(selectedPack.id, items);
      }
      setPackState(selectedPack.id, {
        status: 'running',
        launchProgress: { message: `${label}: удаление старых файлов...`, indeterminate: true },
      });
      await api.deleteInstance(selectedPack.id);
      setPackState(selectedPack.id, {
        status: 'running',
        launchProgress: { message: `${label}: скачивание новой версии...`, indeterminate: true },
      });
      await installPack();
      if (mode !== 'clean') {
        setPackState(selectedPack.id, {
          status: 'running',
          launchProgress: { message: `${label}: восстановление данных...`, indeterminate: true },
        });
        await api.restoreBackup(selectedPack.id);
      }
      await restoreAddons(label);
      await api.setInstalledVersion(selectedPack.id, selectedPack.version);
      await applyQuickskinDefaultSkin(selectedPack.id, true);
      setPackState(selectedPack.id, { status: 'installed', launchProgress: undefined, updateAvailable: false, updateStatus: 'none' });
    } finally {
      setDownloadPaused(false);
      setDownloadingPackId(null);
    }
  };

  /** Полный запуск: сброс состояния, сохранение времени и вызов launchPack. */
  const doLaunch = async () => {
    if (!selectedPack) return;
    // Предыдущая сессия (если лаунчер перезапускал игру без выхода) — в статистику сборки
    const prevPackId = useLauncherStore.getState().runningPackId;
    if (prevPackId && prevPackId !== selectedPack.id) {
      void useLauncherStore.getState().addPackPlaytime(prevPackId);
    }
    setRunningPackId(selectedPack.id);
    try {
      setPackState(selectedPack.id, { status: 'running', launchProgress: { message: 'Подготовка...', indeterminate: true } });
      await applyQuickskinDefaultSkin(selectedPack.id, false);
      await launchPack();
      useLauncherStore.setState({ sessionStart: Date.now() });
      setPackState(selectedPack.id, { launchProgress: undefined });
    } catch (e: any) {
      setPackState(selectedPack.id, { status: 'error', error: e?.message || String(e) });
      setRunningPackId(null);
    }
  };

  const handleClick = async () => {
    if (!selectedPack || waitingForRelease) return;

    if (status === 'not_installed' || status === 'error') {
      // Из состояния ошибки позволяем перезапуститься без перезагрузки лаунчера:
      // если сборка установлена — пробуем запуск, иначе повторяем установку.
      let shouldInstall = status === 'not_installed';
      if (status === 'error') {
        try {
          const info = await api.getInstanceInfo(selectedPack.id);
          shouldInstall = !info.installed;
        } catch {
          shouldInstall = true;
        }
      }
      if (shouldInstall) {
        setPackState(selectedPack.id, { status: 'downloading', progress: { bytes: 0, total: 0, percent: 0 } });
        setDownloadingPackId(selectedPack.id);
        try {
          await installPack();
          await restoreAddons('Установка сборки');
          await api.setInstalledVersion(selectedPack.id, selectedPack.version);
          await applyQuickskinDefaultSkin(selectedPack.id, true);
          setPackState(selectedPack.id, { status: 'installed', updateAvailable: false, updateStatus: 'none' });
          setDownloadingPackId(null);
        } catch (e: any) {
          setDownloadPaused(false);
          if (String(e).includes('DOWNLOAD_CANCELLED')) {
            setPackState(selectedPack.id, { status: 'not_installed', progress: undefined });
          } else {
            setPackState(selectedPack.id, { status: 'error', error: e?.message || String(e) });
          }
          setDownloadingPackId(null);
        }
        return;
      }
      await doLaunch();
      return;
    }

    if (status === 'installed') {
      if (isMajorUpdate) {
        setUpdateMenuOpen(true);
        return;
      }
      await doLaunch();
    }
  };

  const reinstallPack = async () => {
    if (!selectedPack) return;
    setMenuOpen(false);
    try {
      await api.deleteInstance(selectedPack.id);
    } catch {}
    setPackState(selectedPack.id, { status: 'downloading', progress: { bytes: 0, total: 0, percent: 0 } });
    setDownloadingPackId(selectedPack.id);
    try {
      await installPack();
      await restoreAddons('Переустановка');
      await api.setInstalledVersion(selectedPack.id, selectedPack.version);
      await applyQuickskinDefaultSkin(selectedPack.id, true);
      setPackState(selectedPack.id, { status: 'installed', updateAvailable: false, updateStatus: 'none' });
      setDownloadingPackId(null);
    } catch (e: any) {
      setPackState(selectedPack.id, { status: 'error', error: e?.message || String(e) });
      setDownloadingPackId(null);
    }
  };

  const deletePack = async () => {
    if (!selectedPack) return;
    setMenuOpen(false);
    try {
      await api.deleteInstance(selectedPack.id);
      // Файлы аддонов ушли вместе со сборкой — снимаем отметки, иначе после
      // повторной установки они показывались бы установленными.
      await useLauncherStore.getState().clearPackAddons(selectedPack.id);
      setPackState(selectedPack.id, { status: 'not_installed' });
    } catch (e: any) {
      setPackState(selectedPack.id, { status: 'error', error: e?.message || String(e) });
    }
  };

  return (
    <div className="relative flex flex-col items-end gap-2.5">
      {status === 'error' && packState?.error && !errorHidden && (
        <div className="absolute right-0 -top-24 w-[420px] p-4 rounded-2xl bg-red-500/10 border border-red-500/40 backdrop-blur-md shadow-xl shadow-black/40 animate-slide-down text-left">
          <div className="flex items-center gap-2 mb-1.5">
            <svg className="w-4 h-4 text-red-400 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L4.082 16.5c-.77.833.192 2.5 1.732 2.5z" />
            </svg>
            <span className="text-sm font-bold text-red-400">Не удалось запустить</span>
            <button
              onClick={() => setErrorHidden(true)}
              title="Скрыть"
              className="ml-auto w-6 h-6 rounded-full flex items-center justify-center text-red-400/60
                         hover:text-red-300 hover:bg-red-500/15 transition-all cursor-pointer active:scale-90"
            >
              <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
          <div className="text-xs text-red-300/90 whitespace-pre-line leading-relaxed pr-6">
            {packState.error}
          </div>
        </div>
      )}

      {/* Кнопки в один ряд: обновление — слева, «Играть» — по центру, меню (три полоски) — справа */}
      <div className="flex items-center gap-2">
        {/* Кнопка обновления (только если сборка установлена и есть апдейт) */}
        {needsUpdate && (
          <button
            onClick={() => setUpdateMenuOpen(true)}
            className={`px-4 py-3.5 rounded-full font-bold text-sm tracking-wider
                        transition-all duration-200 flex items-center justify-center border active:scale-95 cursor-pointer
                        ${isMajorUpdate
                          ? 'bg-red-500/15 text-red-400 border-red-500/40 hover:bg-red-500/25'
                          : 'bg-sky-500/15 text-sky-400 border-sky-500/40 hover:bg-sky-500/25'
                        }`}
            title={isMajorUpdate ? 'Обязательное обновление' : 'Доступно обновление'}
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
          </button>
        )}

        <div className="relative group">
          <button
            onClick={handleClick}
            disabled={status === 'downloading' || isMajorUpdate || waitingForRelease}
            className={`
              px-10 py-3.5 rounded-full font-bold text-sm tracking-wider
              transition-all duration-200 flex items-center justify-center min-w-[180px] border
              ${waitingForRelease
                ? 'bg-riv-surface-light text-riv-text-muted border-riv-border cursor-not-allowed opacity-80'
                : isMajorUpdate
                ? 'bg-riv-surface-light text-riv-text-muted border-riv-border cursor-not-allowed opacity-60'
                : status === 'installed' || status === 'not_installed'
                ? 'btn-shine bg-riv-yellow text-riv-on-accent hover:bg-yellow-400 active:scale-95 border-riv-yellow shadow-lg shadow-riv-accent/20'
                : status === 'running'
                ? 'bg-green-500/15 text-green-400 border-green-500/30'
                : status === 'downloading'
                ? 'bg-riv-surface-light text-riv-text-muted border-riv-border cursor-wait'
                : 'bg-red-500/15 text-red-400 border-red-500/30'
              }
            `}
          >
            {getButtonContent()}
          </button>

          {updateMenuOpen && needsUpdate && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setUpdateMenuOpen(false)} />
              <div className="absolute right-0 bottom-full mb-3 z-50 w-80 rounded-2xl glass overflow-hidden animate-menu-in shadow-2xl shadow-black/50">
                <div className="px-4 pt-3 pb-1 text-xs font-bold text-riv-text-muted tracking-wider uppercase">
                  Обновить сборку
                </div>
                <button
                  onClick={() => runUpdate('clean')}
                  className="w-full flex items-start gap-3 px-4 py-3 hover:bg-white/5 transition-colors text-left cursor-pointer"
                >
                  <svg className="w-4 h-4 text-riv-text-muted flex-shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                  </svg>
                  <span className="text-sm">
                    <span className="block text-riv-text font-semibold">Чистое обновление</span>
                    <span className="block text-xs text-riv-text-muted mt-0.5">
                      Полная замена игровых файлов, ничего не сохраняется
                    </span>
                  </span>
                </button>
                <button
                  onClick={() => runUpdate('auto')}
                  className="w-full flex items-start gap-3 px-4 py-3 hover:bg-white/5 transition-colors text-left cursor-pointer"
                >
                  <svg className="w-4 h-4 text-riv-accent-text flex-shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4" />
                  </svg>
                  <span className="text-sm">
                    <span className="block text-riv-text font-semibold">Автоматический бекап</span>
                    <span className="block text-xs text-riv-text-muted mt-0.5">
                      Только замена модификаций, локальные файлы сохраняются
                    </span>
                  </span>
                </button>
                <button
                  onClick={openSelect}
                  className="w-full flex items-start gap-3 px-4 py-3 hover:bg-white/5 transition-colors text-left cursor-pointer"
                >
                  <svg className="w-4 h-4 text-sky-400 flex-shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                  </svg>
                  <span className="text-sm">
                    <span className="block text-riv-text font-semibold">Выборочный бекап</span>
                    <span className="block text-xs text-riv-text-muted mt-0.5">
                      Вручную выбрать файлы для сохранения
                    </span>
                  </span>
                </button>
              </div>
            </>
          )}

          {(status === 'downloading' || (status === 'running' && launchProgress)) && (
            <div className="absolute bottom-full right-0 mb-3 z-50 w-[320px] opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto transition-opacity duration-150">
              <ProgressHoverCard
                percent={status === 'downloading' ? progress : launchProgress?.percent}
                indeterminate={status === 'downloading' ? false : launchProgress?.indeterminate}
                speed={status === 'downloading' ? packState?.progress?.speed : launchProgress?.speed}
                eta={status === 'downloading' ? packState?.progress?.eta : launchProgress?.eta}
                steps={status === 'downloading' ? packState?.progress?.steps : launchProgress?.steps}
                message={status === 'downloading' ? 'Загрузка сборки' : launchProgress?.message}
              />
            </div>
          )}
        </div>

        <div className="relative flex-shrink-0">
          <button
            onClick={() => setMenuOpen((v) => !v)}
            className="w-12 h-12 rounded-full bg-riv-surface-light hover:bg-riv-border transition-all duration-200 flex items-center justify-center border border-riv-border hover:border-riv-text-muted cursor-pointer active:scale-90"
            title="Меню сборки"
          >
            <svg className="w-5 h-5 text-riv-text-muted" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>

          {menuOpen && (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setMenuOpen(false)}
              />
              <div className="absolute right-0 bottom-full mb-2 z-50 w-60 rounded-2xl glass overflow-hidden animate-menu-in shadow-2xl shadow-black/50">
                {!waitingForRelease && (
                  <button
                    onClick={reinstallPack}
                    disabled={status === 'downloading'}
                    className="w-full flex items-center gap-3 px-4 py-3 hover:bg-white/5 transition-colors text-left cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <svg className="w-4 h-4 text-riv-accent-text flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                    </svg>
                    <span className="text-sm text-riv-text">Переустановить сборку</span>
                  </button>
                )}
                <button
                  onClick={deletePack}
                  disabled={status === 'downloading'}
                  className="w-full flex items-center gap-3 px-4 py-3 hover:bg-white/5 transition-colors text-left cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <svg className="w-4 h-4 text-red-400 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                  </svg>
                  <span className="text-sm text-red-400">Удалить сборку</span>
                </button>
                <button
                  onClick={() => {
                    if (!selectedPack) return;
                    setMenuOpen(false);
                    api.openInstanceFolder(selectedPack.id);
                  }}
                  className="w-full flex items-center gap-3 px-4 py-3 hover:bg-white/5 transition-colors text-left cursor-pointer"
                >
                  <svg className="w-4 h-4 text-riv-text-muted flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" />
                  </svg>
                  <span className="text-sm text-riv-text">Открыть папку сборки</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {status === 'downloading' && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void togglePause()}
            className="px-4 py-1.5 rounded-full bg-riv-surface-light/80 border border-riv-border text-xs
                       font-semibold text-riv-text hover:border-riv-text-muted transition-colors cursor-pointer"
          >
            {downloadPaused ? 'Продолжить' : 'Пауза'}
          </button>
          <button
            type="button"
            onClick={() => void cancelInstall()}
            className="px-4 py-1.5 rounded-full bg-red-500/10 border border-red-500/30 text-xs
                       font-semibold text-red-400 hover:bg-red-500/20 transition-colors cursor-pointer"
          >
            Отмена
          </button>
        </div>
      )}

      <div className="absolute -bottom-7 right-0 whitespace-nowrap">
        <span key={statusLabel} className="inline-block text-xs text-riv-text-muted animate-content-in">
          {statusLabel}
        </span>
      </div>

      <Modal
        open={selectOpen}
        onClose={() => setSelectOpen(false)}
        cardClassName="w-full max-w-md mx-4 rounded-2xl glass border border-riv-border p-6 space-y-4"
        zIndex={60}
      >
            <div>
              <div className="text-lg font-bold text-riv-text">Выборочный бекап</div>
              <div className="text-xs text-riv-text-muted mt-1">
                Отметьте файлы и папки, которые нужно перенести в новую версию
              </div>
            </div>

            {entriesLoading ? (
              <div className="flex items-center justify-center py-10">
                <CircularProgress percent={0} indeterminate size={26} strokeWidth={3} className="text-riv-accent-text" />
              </div>
            ) : selectingError ? (
              <div className="text-sm text-red-400 py-4">{selectingError}</div>
            ) : (
              <div className="max-h-64 overflow-y-auto rounded-xl border border-riv-border divide-y divide-riv-border/50">
                {entries.length === 0 ? (
                  <div className="px-4 py-6 text-center text-sm text-riv-text-muted">
                    Нет файлов для выбора
                  </div>
                ) : (
                  entries.map((entry) => {
                    const checked = selected.has(entry.name);
                    return (
                      <label
                        key={entry.name}
                        className="flex items-center gap-3 px-4 py-2.5 hover:bg-white/5 transition-colors cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelected((prev) => {
                              const next = new Set(prev);
                              if (checked) next.delete(entry.name);
                              else next.add(entry.name);
                              return next;
                            })
                          }
                          className="w-4 h-4 accent-riv-yellow flex-shrink-0 cursor-pointer"
                        />
                        {entry.is_dir ? (
                          <svg className="w-4 h-4 text-riv-accent-text flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" />
                          </svg>
                        ) : (
                          <svg className="w-4 h-4 text-riv-text-muted flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                          </svg>
                        )}
                        <span className="text-sm text-riv-text truncate">{entry.name}</span>
                      </label>
                    );
                  })
                )}
              </div>
            )}

            <div className="flex items-center justify-between pt-1">
              <button
                onClick={() => {
                  setSelected(new Set(entries.map((e) => e.name)));
                }}
                className="text-xs text-riv-text-muted hover:text-riv-text transition-colors cursor-pointer"
              >
                Выбрать все
              </button>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setSelectOpen(false)}
                  className="px-4 py-2 rounded-full text-sm text-riv-text-muted hover:text-riv-text hover:bg-white/5 transition-colors cursor-pointer"
                >
                  Отмена
                </button>
                <button
                  onClick={() => {
                    setSelectOpen(false);
                    runUpdate('selective');
                  }}
                  disabled={status === 'downloading'}
                  className="px-5 py-2 rounded-full text-sm font-bold bg-riv-yellow text-riv-on-accent hover:bg-yellow-400 active:scale-95 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Обновить
                </button>
              </div>
            </div>
      </Modal>
    </div>
  );
}