import type { CSSProperties, ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useLauncherStore } from '../store';
import RivCoinIcon from './RivCoinIcon';
import SkinHead from './SkinHead';

const appWindow = getCurrentWindow();

/** Рив коины: иконка + цифра с сервера (или прочерк если нет данных). */
function RivCoins() {
  const rivCoins = useLauncherStore((s) => s.rivCoins);

  return (
    <div className="flex items-center gap-1.5 pl-1" title="Рив коины">
      <RivCoinIcon className="w-5 h-5 flex-shrink-0" />
      <span className="text-sm font-bold text-riv-accent-text tabular-nums">
        {rivCoins === null ? '—' : rivCoins.toLocaleString('ru-RU')}
      </span>
    </div>
  );
}

function WindowButton({
  onClick,
  title,
  danger,
  children,
}: {
  onClick: () => void;
  title: string;
  danger?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      // Не даём mousedown дотянуться до drag-слоя: клик обязан остаться на кнопке.
      onMouseDown={(e) => e.stopPropagation()}
      title={title}
      className={`w-8 h-8 rounded-full flex items-center justify-center transition-all duration-200 cursor-pointer active:scale-90 ${
        danger
          ? 'text-riv-text-muted hover:text-red-400 hover:bg-red-500/20'
          : 'text-riv-text-muted hover:text-riv-text hover:bg-white/10'
      }`}
    >
      {children}
    </button>
  );
}

/** Закрытие окна: обычный close(), а если invoke не сработал — принудительно destroy. */
function closeWindow() {
  appWindow.close().catch(() => {
    try {
      appWindow.destroy();
    } catch {}
  });
}

/**
 * Верхняя панель — не цельная полоса, а набор отдельных плит поверх баннера.
 * Позиционируется абсолютно в App, поэтому фон и границы отсутствуют.
 */
export default function TopBar() {
  const account = useLauncherStore((s) => s.account);
  const setShowSettings = useLauncherStore((s) => s.setShowSettings);
  const setShowAccount = useLauncherStore((s) => s.setShowAccount);
  const devMode = useLauncherStore((s) => s.devMode);

  // Иконка «развернуть» меняется на «восстановить» и обратно
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void appWindow.isMaximized().then((v) => {
      if (!disposed) setMaximized(v);
    });
    void appWindow.onResized(async () => {
      if (disposed) return;
      setMaximized(await appWindow.isMaximized());
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  const displayName = account?.name || 'Войти';

  return (
    // Drag-зона вынесена в отдельный слой (absolute inset-0), лежащий ПОД кнопками.
    // Раньше data-tauri-drag-region висел на контейнере вместе с кнопками: на Windows
    // перехват перетаскивания съедал клики по кнопкам, из-за чего крестик (и не только)
    // переставал работать. Теперь за пустое место таскается окно, а кнопки кликаются.
    <div className="absolute inset-x-0 top-0 z-30 h-14">
      <div data-tauri-drag-region className="absolute inset-0" />

      {/* Справа: три отдельные плиты */}
      <div className="absolute right-4 top-2.5 flex items-center gap-2">
        {/* DevMode badge */}
        {devMode && (
          <div className="plate rounded-full h-10 px-3 flex items-center gap-1.5 bg-purple-500/15 border border-purple-500/40">
            <div className="w-2 h-2 rounded-full bg-purple-400 animate-pulse" />
            <span className="text-xs font-bold text-purple-400 tracking-wider">DEV</span>
          </div>
        )}

        {/* Рив коины + аккаунт */}
        <button
          onClick={() => setShowAccount(true)}
          data-tour="login"
          title={account ? 'Аккаунт' : 'Войти в аккаунт'}
          style={{ '--i': 0 } as CSSProperties}
          className={`stagger-item plate rounded-full h-10 pl-2.5 pr-1.5 flex items-center gap-2.5 cursor-pointer
                      transition-all duration-200 hover:bg-white/10 active:scale-[0.97] ${
                        account ? '' : 'ring-1 ring-riv-yellow/40'
                      }`}
        >
          <RivCoins />

          <div className="w-px h-5 bg-white/15" />

          <div className="flex items-center gap-2 pr-1">
            <span
              className={`text-sm max-w-[130px] truncate ${
                account ? 'text-riv-text' : 'text-riv-accent-text font-semibold'
              }`}
            >
              {displayName}
            </span>
            {/* Голова скина вместо буквы ника */}
            <div
              className={`rounded-full flex-shrink-0 border ${
                account ? 'border-white/15' : 'border-riv-yellow/50'
              }`}
            >
              <SkinHead uuid={account?.id} size={26} />
            </div>
          </div>
        </button>

        {/* Настройки */}
        <div
          style={{ '--i': 1 } as CSSProperties}
          className="stagger-item plate rounded-full h-10 px-1 flex items-center"
        >
          <button
            onClick={() => setShowSettings(true)}
            title="Настройки"
            className="w-8 h-8 rounded-full flex items-center justify-center text-riv-text-muted
                       hover:text-riv-text hover:bg-white/10 transition-all duration-200
                       cursor-pointer active:scale-90 hover:rotate-45"
          >
            <svg className="w-[18px] h-[18px]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.066 2.573c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.573 1.066c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.066-2.573c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
          </button>
        </div>

        {/* Кнопки окна */}
        <div
          style={{ '--i': 2 } as CSSProperties}
          className="stagger-item plate rounded-full h-10 px-1 flex items-center gap-0.5"
        >
          <WindowButton onClick={() => appWindow.minimize()} title="Свернуть">
            <svg className="w-[14px] h-[14px]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M20 12H4" />
            </svg>
          </WindowButton>
          <WindowButton onClick={() => appWindow.toggleMaximize()} title={maximized ? 'Восстановить' : 'Развернуть'}>
            {maximized ? (
              <svg className="w-[13px] h-[13px]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M9 9V4.5M9 9H4.5M9 9L3.75 3.75M9 15v4.5M9 15H4.5M9 15l-5.25 5.25M15 9h4.5M15 9V4.5M15 9l5.25-5.25M15 15h4.5M15 15v4.5m0-4.5l5.25 5.25" />
              </svg>
            ) : (
              <svg className="w-[13px] h-[13px]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5l-5-5m5 5v-4m0 4h-4" />
              </svg>
            )}
          </WindowButton>
          <WindowButton onClick={() => closeWindow()} title="Закрыть" danger>
            <svg className="w-[14px] h-[14px]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </WindowButton>
        </div>
      </div>
    </div>
  );
}
