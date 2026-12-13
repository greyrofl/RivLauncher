import { useState, useRef, useEffect } from 'react';
import { useLauncherStore } from '../store';
import { api, type ServerStatus } from '../api';
import { formatPlaytimeShort } from '../format';
import WikiWidget from './WikiWidget';
import LaunchButton from './LaunchButton';
import PackBackground from './PackBackground';
import SocialRail from './SocialRail';
import AssetImage from './ui/AssetImage';

function AddonsButton() {
  const setShowAddons = useLauncherStore((s) => s.setShowAddons);
  return (
    <button
      onClick={() => setShowAddons(true)}
      data-tour="addons"
      className="px-5 py-2.5 rounded-full bg-riv-surface-light/80 hover:bg-riv-border border border-riv-border hover:border-riv-text-muted backdrop-blur-sm transition-all flex items-center gap-2 text-riv-text-muted hover:text-riv-text text-xs font-bold tracking-wider cursor-pointer active:scale-95"
    >
      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M11.42 15.17L17.25 21A2.652 2.652 0 0021 17.25l-5.877-5.877M11.42 15.17l2.496-3.03c.317-.384.74-.626 1.208-.766M11.42 15.17l-4.655 5.653a2.548 2.548 0 11-3.586-3.586l6.837-5.63m5.108-.233c.55-.164 1.163-.188 1.743-.14a4.5 4.5 0 004.486-6.336l-3.276 3.277a3.004 3.004 0 01-2.25-2.25l3.276-3.276a4.5 4.5 0 00-6.336 4.486c.091 1.076-.071 2.264-.904 2.95l-.102.085m-1.745 1.437L5.909 7.5H4.5L2.25 3.75l1.5-1.5L7.5 4.5v1.409l4.26 4.26m-1.745 1.437l1.745-1.437m6.615 8.206L15.75 15.75M4.867 19.125h.008v.008h-.008v-.008z" />
      </svg>
      АДДОНЫ
    </button>
  );
}

/**
 * Онлайн-бейдж: пинг-проверка сервера сборки через API.
 * Если у сборки есть server_ip — показываем проверку онлайна,
 * иначе сезон считается закрытым.
 */
function OnlineBadge() {
  const selectedPack = useLauncherStore((s) => s.getSelectedPack());
  const [serverStatus, setServerStatus] = useState<ServerStatus | null>(null);
  const serverIp = selectedPack?.server_ip;

  // Пинг сервера каждые 30 секунд + сразу после монтирования
  useEffect(() => {
    setServerStatus(null);
    if (!serverIp) return;
    let cancelled = false;
    const ping = async () => {
      try {
        const status = await api.pingServer(serverIp);
        if (!cancelled) setServerStatus(status);
      } catch {
        if (!cancelled) {
          setServerStatus({ online: false, players: 0, maxPlayers: 0, version: null });
        }
      }
    };
    void ping();
    const timer = setInterval(ping, 30_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [serverIp]);

  // Собираем ключ состояния: проверка / онлайн / офлайн / закрыт
  const statusKey = serverIp
    ? serverStatus
      ? serverStatus.online
        ? 'online'
        : 'offline'
      : 'checking'
    : 'closed';

  return (
    <span className="px-3 py-1 rounded-full bg-riv-surface-light/80 text-riv-text-muted text-xs font-semibold border border-riv-border flex items-center gap-1.5">
      {serverIp ? (
        <span key={statusKey} className="flex items-center gap-1.5 animate-content-in">
          {serverStatus ? (
            serverStatus.online ? (
              <>
                <span className="w-2 h-2 rounded-full bg-green-400 animate-pulse flex-shrink-0" />
                <span className="text-riv-text tabular-nums">
                  {serverStatus.players}/{serverStatus.maxPlayers} онлайн
                </span>
              </>
            ) : (
              <>
                <span className="w-2 h-2 rounded-full bg-red-400/70 flex-shrink-0" />
                <span>Сервер офлайн</span>
              </>
            )
          ) : (
            <>
              <span className="w-2 h-2 rounded-full bg-riv-text-muted/40 animate-pulse flex-shrink-0" />
              <span>Проверка онлайна...</span>
            </>
          )}
        </span>
      ) : (
        <>
          <span className="w-2 h-2 rounded-full bg-riv-text-muted/40 flex-shrink-0" />
          <span>Сезон закрыт</span>
        </>
      )}
    </span>
  );
}

export default function MainContent() {
  const selectedPack = useLauncherStore((s) => s.getSelectedPack());
  const selectPack = useLauncherStore((s) => s.selectPack);
  const getFamilyMembers = useLauncherStore((s) => s.getFamilyMembers);
  const loading = useLauncherStore((s) => s.loading);
  const error = useLauncherStore((s) => s.error);
  const fetchConfig = useLauncherStore((s) => s.fetchConfig);
  const playtimeByPack = useLauncherStore((s) => s.settings.playtimeByPack) || {};
  const addonsEnabled = useLauncherStore((s) => s.config?.features?.addons === true);

  const familyMembers = selectedPack ? getFamilyMembers(selectedPack) : [];
  const hasFamily = familyMembers.length > 1;
  // Наиграно в выбранной сборке (локальный подсчёт лаунчера)
  const packPlaytime = selectedPack ? playtimeByPack[selectedPack.id] || 0 : 0;

  const [versionOpen, setVersionOpen] = useState(false);
  const versionRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!versionOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (versionRef.current && !versionRef.current.contains(e.target as Node)) {
        setVersionOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [versionOpen]);

  if (!selectedPack) {
    return (
      <div className="h-full flex items-center justify-center px-10">
        <div className="text-center max-w-md">
          <div
            className={`w-16 h-16 rounded-2xl mx-auto mb-4 flex items-center justify-center border ${
              error
                ? 'bg-red-500/10 border-red-500/30'
                : 'bg-riv-surface-light border-riv-border'
            }`}
          >
            {error ? (
              <svg className="w-7 h-7 text-red-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
              </svg>
            ) : (
              <span className="text-3xl font-black text-riv-accent-text animate-pulse">R</span>
            )}
          </div>

          {error ? (
            <>
              <p className="text-riv-text text-sm font-semibold mb-1.5">
                Не удалось загрузить конфигурацию
              </p>
              {/* Если ошибка при получении JSON — показываем текст ошибки */}
              <p className="text-riv-text-muted text-xs font-mono break-words mb-5">{error}</p>
              <button
                onClick={() => fetchConfig()}
                disabled={loading}
                className="px-5 py-2.5 rounded-xl bg-riv-yellow text-riv-on-accent font-bold text-sm
                           hover:bg-yellow-400 transition-colors cursor-pointer
                           disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {loading ? 'Загрузка...' : 'Повторить'}
              </button>
            </>
          ) : (
            <p className="text-riv-text-muted text-sm">
              {loading ? 'Загрузка конфигурации...' : 'Выберите сборку для запуска'}
            </p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="h-full relative overflow-hidden">
      <PackBackground pack={selectedPack} />

      <div key={selectedPack.id} className="relative h-full flex flex-col">
        {/* Логотип сборки: отступ сверху, чтобы не сливаться с заголовком окна */}
        <div className="px-10 pt-6 animate-slide-left">
          <div className="h-24 mb-4 flex items-center">
            <AssetImage
              src={selectedPack.assets.main_logo}
              alt={selectedPack.name}
              className="pixel-img h-full w-auto max-w-[400px] object-contain"
              draggable={false}
            />
          </div>
          <div className="flex items-center gap-3">
            {hasFamily ? (
              <div ref={versionRef} className="relative">
                <button
                  onClick={() => setVersionOpen((v) => !v)}
                  data-tour="version"
                  className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-riv-yellow/15 text-riv-accent-text
                             text-xs font-semibold border border-riv-yellow/30 hover:bg-riv-yellow/25 transition-colors cursor-pointer"
                >
                  v{selectedPack.version}
                  <svg
                    className={`w-3 h-3 transition-transform duration-200 ${versionOpen ? 'rotate-180' : ''}`}
                    fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                  </svg>
                </button>

                {versionOpen && (
                  <div
                    className="absolute top-full left-0 mt-1.5 min-w-[220px] rounded-xl border border-riv-border
                                    bg-riv-dark/95 backdrop-blur-md shadow-xl shadow-black/40 overflow-hidden z-50 animate-menu-in"
                    style={{ transformOrigin: 'top left' }}
                  >
                    {familyMembers.map((m) => (
                      <button
                        key={m.id}
                        onClick={() => {
                          setVersionOpen(false);
                          selectPack(m.id);
                        }}
                        className={`w-full text-left px-4 py-2.5 text-xs transition-colors cursor-pointer
                                    ${m.id === selectedPack.id
                                      ? 'bg-riv-yellow/15 text-riv-accent-text font-semibold'
                                      : 'text-riv-text-muted hover:bg-white/5 hover:text-riv-text'}`}
                      >
                        <span className="font-medium">{m.name}</span>
                        <span className="ml-2 opacity-60">v{m.version}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <span className="px-3 py-1 rounded-full bg-riv-yellow/15 text-riv-accent-text text-xs font-semibold border border-riv-yellow/30">
                v{selectedPack.version}
              </span>
            )}
            <span className="px-3 py-1 rounded-full bg-riv-surface-light/80 text-riv-text-muted text-xs font-semibold border border-riv-border">
              {selectedPack.modloader} {selectedPack.mc_version}
            </span>
            <OnlineBadge />
            {packPlaytime > 0 && (
              <span
                title="Наиграно в этой сборке (по данным лаунчера)"
                className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-riv-surface-light/80 text-riv-text-muted text-xs font-semibold border border-riv-border"
              >
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <span className="tabular-nums">{formatPlaytimeShort(packPlaytime)}</span>
              </span>
            )}
          </div>
        </div>

        <div className="flex-1" />

        <div className="flex items-end justify-between px-10 pb-10 gap-8">
          <div className="w-80 flex-shrink-0 animate-slide-up" style={{ animationDelay: '80ms' }}>
            <WikiWidget />
          </div>

          <div className="flex flex-col items-end gap-3 relative pb-1 animate-slide-up" style={{ animationDelay: '120ms' }}>
            {addonsEnabled && (selectedPack.addons?.length ?? 0) > 0 && (
              <div className="flex items-center gap-2">
                <AddonsButton />
              </div>
            )}
            <LaunchButton />
          </div>
        </div>

        <SocialRail />
      </div>
    </div>
  );
}
