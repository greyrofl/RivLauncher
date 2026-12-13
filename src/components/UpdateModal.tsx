import { useRef, useState } from 'react';
import { useLauncherStore } from '../store';
import { api } from '../api';
import { CircularProgress } from './ProgressCard';
import Modal from './ui/Modal';

export default function UpdateModal() {
  const launcherUpdate = useLauncherStore((s) => s.launcherUpdate);
  const setLauncherUpdate = useLauncherStore((s) => s.setLauncherUpdate);
  const [updating, setUpdating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [percent, setPercent] = useState(0);

  // Во время exit-анимации launcherUpdate уже null — держим последние
  // ненулевые данные, чтобы текст не мигал пустыми значениями
  const lastUpdateRef = useRef(launcherUpdate);
  if (launcherUpdate) lastUpdateRef.current = launcherUpdate;
  const shownUpdate = launcherUpdate ?? lastUpdateRef.current;

  const open = !!launcherUpdate?.available;

  const updateContent = () => {
    if (updating) {
      return (
        <div className="flex items-center gap-3">
          <CircularProgress percent={percent} size={22} strokeWidth={3} className="text-riv-accent-text" />
          <span className="text-sm font-bold tracking-wide text-riv-text">
            {percent > 0 ? `СКАЧИВАНИЕ ${percent}%` : 'ПОДГОТОВКА...'}
          </span>
        </div>
      );
    }
    return (
      <div className="flex items-center gap-2.5">
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
        </svg>
        <span className="tracking-wider">ОБНОВИТЬ ЛАУНЧЕР</span>
      </div>
    );
  };

  const handleUpdate = async () => {
    if (!shownUpdate?.downloadUrl || updating) return;
    setUpdating(true);
    setError(null);
    try {
      const launcherDir = await api.getLauncherDir();
      const cleanUrl = shownUpdate.downloadUrl.split('?')[0];
      const fileName = cleanUrl.split('/').pop() || 'RivLauncherSetup.exe';
      const destPath = `${launcherDir}\\temp\\${fileName}`;
      await api.downloadFile({ url: shownUpdate.downloadUrl, destPath });
      setPercent(100);
      await api.installLauncherUpdate(destPath);
    } catch (e: any) {
      setError(e?.message || String(e));
      setUpdating(false);
    }
  };

  const handleLater = () => {
    setUpdating(false);
    setError(null);
    setLauncherUpdate(null);
    lastUpdateRef.current = null;
  };

  return (
    <Modal
      open={open}
      onClose={handleLater}
      closeOnBackdrop={false}
      zIndex={70}
      cardClassName="w-full max-w-lg mx-4 rounded-2xl glass border border-sky-500/30 p-8 space-y-6 text-center"
    >
      <div className="w-16 h-16 rounded-2xl bg-sky-500/15 mx-auto flex items-center justify-center border border-sky-500/40 animate-pop-in">
        <svg className="w-8 h-8 text-sky-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
        </svg>
      </div>

      <div>
        <h2 className="text-2xl font-bold text-riv-text">Доступно обновление лаунчера</h2>
        <p className="text-sm text-riv-text-muted mt-2">
          Вышла новая версия <span className="text-sky-400 font-semibold">v{shownUpdate?.version}</span>
          {shownUpdate?.currentVersion && (
            <>
              {' '}(текущая: v{shownUpdate.currentVersion})
            </>
          )}
        </p>
        <p className="text-xs text-riv-text-muted mt-1">
          Для продолжения игры необходимо обновить лаунчер
        </p>
      </div>

      {error && (
        <div className="rounded-xl bg-red-500/10 border border-red-500/40 px-4 py-3 text-sm text-red-400 animate-shake">
          {error}
        </div>
      )}

      <div className="flex flex-col gap-2.5">
        <button
          onClick={handleUpdate}
          disabled={updating}
          className="btn-shine w-full py-3 rounded-full font-bold text-sm tracking-wider bg-sky-500 text-white hover:bg-sky-400 active:scale-95 transition-all duration-200 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center"
        >
          {updateContent()}
        </button>
        <button
          onClick={handleLater}
          disabled={updating}
          className="w-full py-3 rounded-full font-semibold text-sm text-riv-text-muted hover:text-riv-text hover:bg-white/5 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          Позже
        </button>
      </div>
    </Modal>
  );
}
