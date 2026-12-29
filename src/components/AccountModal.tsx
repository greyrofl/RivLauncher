import { useEffect, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { useLauncherStore } from '../store';
import { api } from '../api';
import { getProfileEditUrl } from '../links';
import SkinPreview from './SkinPreview';
import RivCoinIcon from './RivCoinIcon';
import Modal from './ui/Modal';
import ExpandableText from './ui/ExpandableText';
import { combinedPlaytimeMinutes, formatPlaytime } from '../format';

/** Дата первого входа. Если null — не известно пока. */
function formatDate(iso: string | null) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('ru-RU', { day: '2-digit', month: 'long', year: 'numeric' });
}

function StatRow({
  icon,
  label,
  value,
  index,
  expandable,
  action,
}: {
  icon: ReactNode;
  label: string;
  value: ReactNode;
  index: number;
  /** Длинный текст (например «О себе»): не обрезать в одну строку, а давать развернуть. */
  expandable?: boolean;
  action?: ReactNode;
}) {
  return (
    <div
      style={{ '--i': index } as CSSProperties}
      className="stagger-up flex items-center gap-3 px-3 py-2.5 rounded-xl bg-riv-surface-light/60
                 border border-riv-border/70 transition-colors duration-200 hover:border-riv-border"
    >
      <div className="w-8 h-8 rounded-lg bg-riv-dark/70 flex items-center justify-center flex-shrink-0 text-riv-text-muted">
        {icon}
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-[11px] text-riv-text-muted">{label}</div>
        {expandable && typeof value === 'string' ? (
          <ExpandableText
            text={value}
            lines={1}
            className="text-sm font-semibold text-riv-text break-words"
          />
        ) : (
          <div className="text-sm font-semibold text-riv-text truncate">{value}</div>
        )}
      </div>
      {action}
    </div>
  );
}

/** Спиннер внутри кнопки входа. */
function ButtonSpinner() {
  return (
    <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
    </svg>
  );
}

export default function AccountModal({ open }: { open: boolean }) {
  const account = useLauncherStore((s) => s.account);
  const loggingIn = useLauncherStore((s) => s.loggingIn);
  const authError = useLauncherStore((s) => s.authError);
  const login = useLauncherStore((s) => s.login);
  const logout = useLauncherStore((s) => s.logout);
  const setShowAccount = useLauncherStore((s) => s.setShowAccount);
  const setShowCustomizeSkin = useLauncherStore((s) => s.setShowCustomizeSkin);
  // Статистика не защищена secret-эндпоинтом, дергаем её только при открытии.
  // Статус берется из стора: Drasl API отвечает в любом случае.
  const accountStats = useLauncherStore((s) => s.accountStats);
  const playtimeByPack = useLauncherStore((s) => s.settings.playtimeByPack);
  const totalPlaytime = combinedPlaytimeMinutes(accountStats.playtimeMinutes, playtimeByPack);
  const rivCoins = useLauncherStore((s) => s.rivCoins);
  const fetchAccountStats = useLauncherStore((s) => s.fetchAccountStats);
  const profileEditUrl = useLauncherStore((s) => s.config?.profile_edit_url);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [profileLinkError, setProfileLinkError] = useState(false);

  useEffect(() => {
    if (!open || !account) {
      setProfileLinkError(false);
      return;
    }
    const refreshProfile = () => { void fetchAccountStats(); };
    refreshProfile();
    // Подхватываем изменения после возврата из браузера.
    window.addEventListener('focus', refreshProfile);
    return () => window.removeEventListener('focus', refreshProfile);
  }, [open, account, fetchAccountStats]);

  // Ключ для повторной анимации shake
  const [shakeKey, setShakeKey] = useState(0);
  useEffect(() => {
    if (authError) setShakeKey((k) => k + 1);
  }, [authError]);

  const handleLogin = async () => {
    await login(username, password);
    setPassword('');
  };

  const handleLogout = () => {
    logout();
    setUsername('');
    setPassword('');
  };

  const close = () => setShowAccount(false);

  const editAbout = async () => {
    setProfileLinkError(false);
    try {
      await api.openExternal(getProfileEditUrl(profileEditUrl));
    } catch {
      setProfileLinkError(true);
    }
  };

  const closeButton = (
    <button
      onClick={close}
      title="Закрыть"
      className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-riv-surface-light
                 transition-all duration-200 text-riv-text-muted hover:text-riv-text
                 border border-transparent hover:border-riv-border cursor-pointer active:scale-90"
    >
      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
      </svg>
    </button>
  );

  return (
    <Modal open={open} onClose={close} zIndex={50}>
      {account ? (
        <div className="w-full max-w-2xl mx-4 rounded-2xl glass border border-riv-border p-6">
          <div className="flex items-center justify-between mb-5">
            <h2 className="text-lg font-bold text-riv-text">Аккаунт</h2>
            {closeButton}
          </div>

          <div className="flex gap-6">
            {/* Скин: превью игрока. Колонка растягивается по высоте правой части,
                поэтому canvas центрируем — иначе модель «висит» в верхней половине. */}
            <div
              className="rounded-2xl bg-gradient-to-b from-riv-surface-light to-riv-dark border border-riv-border
                         overflow-hidden flex-shrink-0 animate-pop-in flex items-center justify-center"
            >
              <SkinPreview uuid={account.id} width={240} height={320} autoRotate />
            </div>

            {/* Данные: имя и статистика */}
            <div className="flex-1 min-w-0 flex flex-col">
              <div className="animate-slide-right">
                <div className="text-2xl font-bold text-riv-text truncate">{account.name}</div>
                <div className="text-[11px] text-riv-text-muted font-mono truncate mt-1">
                  {account.id || 'UUID недоступен'}
                </div>
              </div>

              <div className="mt-5 space-y-2">
                <StatRow
                  index={0}
                  label="Рив коины"
                  value={
                    <span className="text-riv-accent-text tabular-nums">
                      {rivCoins === null ? '—' : rivCoins.toLocaleString('ru-RU')}
                    </span>
                  }
                  icon={<RivCoinIcon className="w-[18px] h-[18px]" />}
                />
                <div
                  style={{ '--i': 1 } as CSSProperties}
                  className="stagger-up flex items-center gap-3 px-3 py-2.5 rounded-xl bg-riv-surface-light/60
                             border border-riv-border/70 transition-colors duration-200 hover:border-riv-border"
                >
                  <div className="w-8 h-8 rounded-lg bg-riv-dark/70 flex items-center justify-center flex-shrink-0 text-riv-text-muted">
                    <svg className="w-[18px] h-[18px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.6}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                  </div>
                  <div className="min-w-0 flex-1 flex items-center gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] text-riv-text-muted">Первый вход</div>
                      <div className="text-sm font-semibold text-riv-text truncate">{formatDate(accountStats.firstJoin)}</div>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] text-riv-text-muted">Время игры</div>
                      <div className="text-sm font-semibold text-riv-text truncate">{formatPlaytime(totalPlaytime)}</div>
                    </div>
                  </div>
                </div>
                <StatRow
                  index={2}
                  label="Голоса в сезоне"
                  value={
                    <span className="tabular-nums">
                      {accountStats.votesInSeason === null ? '—' : accountStats.votesInSeason}
                    </span>
                  }
                  icon={
                    <svg className="w-[18px] h-[18px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.6}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                  }
                />
                <StatRow
                  index={3}
                  expandable
                  label="О себе"
                  value={accountStats.description ?? <span className="text-riv-text-muted">Не заполнено</span>}
                  icon={
                    <svg className="w-[18px] h-[18px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.6}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M7.5 8.25h9m-9 3H12m-9.75 1.51c0 1.6 1.123 2.994 2.707 3.227 1.129.166 2.27.293 3.423.379.35.026.67.21.865.501L12 21l2.755-4.133a1.14 1.14 0 01.865-.501 48.172 48.172 0 003.423-.379c1.584-.233 2.707-1.626 2.707-3.228V6.741c0-1.602-1.123-2.995-2.707-3.228A48.394 48.394 0 0012 3c-2.392 0-4.744.175-7.043.513C3.373 3.746 2.25 5.14 2.25 6.741v6.018z" />
                    </svg>
                  }
                  action={
                    <button
                      type="button"
                      onClick={editAbout}
                      title="Изменить «О себе» на сайте"
                      aria-label="Изменить «О себе» на сайте"
                      className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 text-riv-text-muted
                                 hover:text-riv-accent-text hover:bg-riv-accent/15 transition-colors cursor-pointer"
                    >
                      <svg aria-hidden="true" className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 5.25l3 3m-13.5 13.5L3 22l.25-2.25 1.5-4.5L17.5 2.5a2.12 2.12 0 013 3L7.75 18.25l-4.5 1.5" />
                      </svg>
                    </button>
                  }
                />
                {profileLinkError && (
                  <p role="status" className="text-xs text-red-400 px-3">Не удалось открыть профиль в браузере.</p>
                )}
              </div>

              <div className="mt-auto pt-5 space-y-2.5">
                <button
                  onClick={() => setShowCustomizeSkin(true)}
                  className="w-full px-4 py-2.5 rounded-xl bg-riv-accent/15 text-riv-accent-text border border-riv-accent/40
                             hover:bg-riv-accent/25 transition-all duration-200 text-sm font-medium cursor-pointer active:scale-[0.98]"
                >
                  Настроить скин
                </button>
                <button
                  onClick={handleLogout}
                  className="w-full px-4 py-2.5 rounded-xl bg-red-500/15 text-red-400 border border-red-500/30
                             hover:bg-red-500/25 transition-all duration-200 text-sm font-medium cursor-pointer active:scale-[0.98]"
                >
                  Выйти
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="w-full max-w-sm mx-4 rounded-2xl glass border border-riv-border p-6 space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-riv-text">Вход</h2>
            {closeButton}
          </div>

          <div className="rounded-xl bg-riv-surface-light border border-riv-border p-4">
            <div className="space-y-2.5">
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Логин"
                autoComplete="off"
                className="w-full px-3 py-2 rounded-lg bg-riv-dark border border-riv-border text-riv-text text-sm outline-none
                           focus:border-riv-accent focus:ring-2 focus:ring-riv-accent/20 transition-all duration-200"
              />
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleLogin();
                  }}
                  placeholder="Пароль"
                  autoComplete="current-password"
                  className="w-full px-3 py-2 pr-10 rounded-lg bg-riv-dark border border-riv-border text-riv-text text-sm outline-none
                             focus:border-riv-accent focus:ring-2 focus:ring-riv-accent/20 transition-all duration-200"
                />
                <button
                  onClick={() => setShowPassword((v) => !v)}
                  title={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg flex items-center justify-center
                             text-riv-text-muted hover:text-riv-text hover:bg-white/5 transition-all duration-200 cursor-pointer"
                >
                  {showPassword ? (
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M3.98 8.223A10.477 10.477 0 001.934 12C3.226 16.338 7.244 19.5 12 19.5c.993 0 1.953-.138 2.863-.395M6.228 6.228A10.45 10.45 0 0112 4.5c4.756 0 8.773 3.162 10.065 7.498a10.523 10.523 0 01-4.293 5.774M6.228 6.228L3 3m3.228 3.228l3.65 3.65m7.894 7.894L21 21m-3.228-3.228l-3.65-3.65m0 0a3 3 0 10-4.243-4.243" />
                    </svg>
                  ) : (
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M2.036 12.322a1.012 1.012 0 010-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178z" />
                      <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                    </svg>
                  )}
                </button>
              </div>
              <button
                onClick={handleLogin}
                disabled={loggingIn || !username || !password}
                className="btn-shine w-full px-4 py-2 rounded-lg bg-riv-accent text-riv-on-accent font-bold text-sm
                           hover:bg-riv-accent-hover transition-all duration-200 cursor-pointer active:scale-[0.98]
                           flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {loggingIn && <ButtonSpinner />}
                {loggingIn ? 'Вход...' : 'Войти'}
              </button>
              {authError && (
                <div key={shakeKey} className="text-xs text-red-400 whitespace-pre-line animate-shake">
                  {authError}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
