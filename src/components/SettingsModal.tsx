import { useEffect, useState } from 'react';
import { useLauncherStore, recommendMaxMemory } from '../store';
import AccentPicker from './AccentPicker';
import Modal from './ui/Modal';
import Toggle from './ui/Toggle';
import { api } from '../api';

/** Пометка «Pre-Release» у версии в подвале настроек. */
const PRE_RELEASE = false;

/** Секция настроек: иконка + заголовок + содержимое. */
function Section({
  icon,
  title,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl bg-riv-surface/60 border border-riv-border/70 p-4 space-y-4">
      <div className="flex items-center gap-2 text-riv-text-muted">
        <span className="text-riv-text-muted/80">{icon}</span>
        <span className="text-xs font-bold tracking-wider uppercase">{title}</span>
      </div>
      {children}
    </div>
  );
}

/** Слайдер памяти: значение в МБ или ГБ + подписи диапазона. */
function MemorySlider({
  label,
  value,
  min,
  max,
  onChange,
  onClamp,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  onClamp?: (v: number) => void;
}) {
  const pct = Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));
  return (
    <div>
      <div className="flex items-baseline justify-between mb-2">
        <label className="text-sm text-riv-text-muted">{label}</label>
        <span className="text-sm font-bold text-riv-text tabular-nums">
          {value >= 1024 ? `${(value / 1024).toFixed(value % 1024 === 0 ? 0 : 1)} ГБ` : `${value} МБ`}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={256}
        value={value}
        onChange={(e) => {
          const v = Number(e.target.value);
          onChange(v);
          onClamp?.(v);
        }}
        className="riv-range"
        style={{
          background: `linear-gradient(to right, rgb(var(--riv-accent)) ${pct}%, #2A2A3A ${pct}%)`,
        }}
      />
    </div>
  );
}

/** Строка с переключателем: значение + подсказка. */
function ToggleRow({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <div className="text-sm text-riv-text">{label}</div>
        {hint && <div className="text-xs text-riv-text-muted mt-0.5">{hint}</div>}
      </div>
      <Toggle checked={checked} onChange={onChange} />
    </div>
  );
}

export default function SettingsModal({ open }: { open: boolean }) {
  const settings = useLauncherStore((s) => s.settings);
  const saveSettings = useLauncherStore((s) => s.saveSettings);
  const setHideSidebarDivider = useLauncherStore((s) => s.setHideSidebarDivider);
  const setShowSettings = useLauncherStore((s) => s.setShowSettings);
  const setShowConsoleOverlay = useLauncherStore((s) => s.setShowConsoleOverlay);
  const restartTour = useLauncherStore((s) => s.restartTour);
  const resetSettings = useLauncherStore((s) => s.resetSettings);
  const minecraftLogs = useLauncherStore((s) => s.minecraftLogs);

  const [minMemory, setMinMemory] = useState(settings.minMemory);
  const [maxMemory, setMaxMemory] = useState(settings.maxMemory);
  const [showConsole, setShowConsole] = useState(settings.showConsole);
  const [launchArgs, setLaunchArgs] = useState(settings.launchArgs);
  const [instancesDir, setInstancesDir] = useState(settings.instancesDir || '');
  const [instancesDirError, setInstancesDirError] = useState<string | null>(null);
  const [resetArmed, setResetArmed] = useState(false);
  const [launcherVersion, setLauncherVersion] = useState('...');
  const [totalMib, setTotalMib] = useState<number | null>(null);

  useEffect(() => {
    api.getLauncherVersion().then(setLauncherVersion).catch(() => {});
  }, []);

  // Синхронизация локального состояния с глобальным при каждом открытии
  useEffect(() => {
    if (open) {
      setMinMemory(settings.minMemory);
      setMaxMemory(settings.maxMemory);
      setShowConsole(settings.showConsole);
      setLaunchArgs(settings.launchArgs);
      setInstancesDir(settings.instancesDir || '');
      setInstancesDirError(null);
      void api.getInstancesDir().then(setInstancesDir).catch(() => {});
      setResetArmed(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const close = () => setShowSettings(false);

  const handleSave = () => {
    // Аккуратно мержим: не затираем installedAddons, hiddenPacks и bgMode
    saveSettings({ ...settings, minMemory, maxMemory, showConsole, launchArgs, instancesDir: instancesDir.trim() || undefined });
    close();
  };

  const applyInstancesDir = async () => {
    setInstancesDirError(null);
    try {
      const path = await api.setInstancesDir(instancesDir);
      setInstancesDir(path);
      saveSettings({ ...settings, instancesDir: path });
    } catch (e: any) {
      setInstancesDirError(e?.message || String(e));
    }
  };

  const openConsole = () => {
    setShowConsoleOverlay(true);
    close();
  };

  // Автоподбор памяти: рекомендуемое значение из общего объема RAM системы
  const applyAutoMemory = async () => {
    let mb = totalMib;
    if (!mb) {
      try {
        mb = await api.getTotalMemoryMB();
      } catch {
        return;
      }
      if (!mb) return;
      setTotalMib(mb);
    }
    const rec = recommendMaxMemory(mb);
    setMaxMemory(rec);
    if (minMemory > rec) setMinMemory(rec);
  };
  const autoValue = totalMib ? recommendMaxMemory(totalMib) : null;

  const ramPresets = [2048, 4096, 8192, 16384];

  return (
    <Modal
      open={open}
      onClose={close}
      cardClassName="w-full max-w-md mx-4 rounded-2xl glass border border-riv-border p-6 space-y-4 max-h-[86vh] flex flex-col"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold text-riv-text">Настройки</h2>
        <button
          onClick={close}
          className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-riv-surface-light transition-all duration-200 text-riv-text-muted hover:text-riv-text border border-transparent hover:border-riv-border cursor-pointer active:scale-90"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      <div className="space-y-3.5 overflow-y-auto pr-1">
        {/* Внешний вид */}
        <Section
          title="Внешний вид"
          icon={
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9.53 16.122a3 3 0 00-5.78 1.128 2.25 2.25 0 01-2.4 2.245 4.5 4.5 0 008.4-2.245c0-.399-.078-.78-.22-1.128zm0 0a15.998 15.998 0 003.388-1.62m-5.043-.025a15.994 15.994 0 011.622-3.395m3.42 3.42a15.995 15.995 0 004.764-4.648l3.876-5.814a1.151 1.151 0 00-1.597-1.597L14.146 6.32a15.996 15.996 0 00-4.649 4.763m3.42 3.42a6.776 6.776 0 00-3.42-3.42" />
            </svg>
          }
        >
          <AccentPicker />
          <ToggleRow
            label="Разделители серверов"
            hint="Линии между группами серверов в левом баре"
            checked={!settings.hideSidebarDivider}
            onChange={(v) => setHideSidebarDivider(!v)}
          />
        </Section>

        {/* Игра */}
        <Section
          title="Игра"
          icon={
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M14.25 6.087c0-.355.186-.676.401-.959.221-.29.349-.634.349-1.003 0-1.036-1.007-1.875-2.25-1.875s-2.25.84-2.25 1.875c0 .369.128.713.349 1.003.215.283.401.604.401.959v0a.64.64 0 01-.657.643 48.39 48.39 0 01-4.163-.3c.186 1.613.293 3.25.315 4.907a.656.656 0 01-.658.663v0c-.355 0-.676-.186-.959-.401a1.647 1.647 0 00-1.003-.349c-1.036 0-1.875 1.007-1.875 2.25s.84 2.25 1.875 2.25c.369 0 .713-.128 1.003-.349.283-.215.604-.401.959-.401v0c.31 0 .555.26.532.57a48.039 48.039 0 01-.642 5.056c1.518.19 3.058.309 4.616.354a.64.64 0 00.657-.643v0c0-.355-.186-.676-.401-.959a1.647 1.647 0 01-.349-1.003c0-1.035 1.008-1.875 2.25-1.875 1.243 0 2.25.84 2.25 1.875 0 .369-.128.713-.349 1.003-.215.283-.4.604-.4.959v0c0 .333.277.599.61.58a48.1 48.1 0 005.427-.63 48.05 48.05 0 00.582-4.717.532.532 0 00-.533-.57v0c-.355 0-.676.186-.959.401-.29.221-.634.349-1.003.349-1.035 0-1.875-1.007-1.875-2.25s.84-2.25 1.875-2.25c.37 0 .713.128 1.003.349.283.215.604.401.96.401v0a.656.656 0 00.658-.663 48.422 48.422 0 00-.37-5.36c-1.886.342-3.81.574-5.766.689a.578.578 0 01-.61-.58v0z" />
            </svg>
          }
        >
          <MemorySlider
            label="Минимальная память"
            value={minMemory}
            min={512}
            max={4096}
            onChange={setMinMemory}
            onClamp={(v) => {
              if (v > maxMemory) setMaxMemory(v);
            }}
          />
          <MemorySlider
            label="Максимальная память"
            value={maxMemory}
            min={1024}
            max={16384}
            onChange={setMaxMemory}
            onClamp={(v) => {
              if (v < minMemory) setMinMemory(v);
            }}
          />
          <div className="flex items-center gap-1.5">
            {ramPresets.map((gb) => (
              <button
                key={gb}
                onClick={() => {
                  setMaxMemory(gb);
                  if (minMemory > gb) setMinMemory(gb);
                }}
                className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all duration-200 cursor-pointer active:scale-95 ${
                  maxMemory === gb
                    ? 'bg-riv-accent/15 text-riv-accent-text border border-riv-accent/40'
                    : 'bg-riv-surface-light text-riv-text-muted border border-riv-border hover:text-riv-text hover:border-riv-text-muted'
                }`}
              >
                {gb / 1024} ГБ
              </button>
            ))}
            <button
              onClick={() => void applyAutoMemory()}
              title="Рекомендовать память под размер вашей системы"
              disabled={!totalMib && !open}
              className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all duration-200 cursor-pointer active:scale-95 ${
                autoValue !== null && maxMemory === autoValue
                  ? 'bg-riv-accent/15 text-riv-accent-text border border-riv-accent/40'
                  : 'bg-riv-surface-light text-riv-text-muted border border-riv-border hover:text-riv-text hover:border-riv-text-muted'
              }`}
            >
              Авто
            </button>
          </div>
          <div>
            <label className="block text-sm text-riv-text-muted mb-1.5">Аргументы запуска</label>
            <input
              value={launchArgs}
              onChange={(e) => setLaunchArgs(e.target.value)}
              placeholder="Поле для аргументов запуска"
              className="w-full px-3 py-2 rounded-lg bg-riv-surface-light border border-riv-border text-riv-text text-sm outline-none focus:border-riv-accent focus:ring-2 focus:ring-riv-accent/20 transition-all duration-200 font-mono"
            />
          </div>
        </Section>

        {/* Хранилище сборок */}
        <Section
          title="Расположение сборок"
          icon={
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" />
            </svg>
          }
        >
          <div>
            <label className="block text-xs text-riv-text-muted mb-1.5">Путь к папке сборок</label>
            <input
              value={instancesDir}
              onChange={(e) => setInstancesDir(e.target.value)}
              placeholder="Оставьте пустым для папки лаунчера"
              className="w-full px-3 py-2 rounded-lg bg-riv-surface-light border border-riv-border text-riv-text text-xs outline-none focus:border-riv-accent font-mono"
            />
            {instancesDirError && <p className="mt-1 text-xs text-red-400">{instancesDirError}</p>}
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => void applyInstancesDir()}
              className="flex-1 px-3 py-2 rounded-lg bg-riv-accent text-riv-on-accent text-xs font-bold hover:bg-riv-accent-hover transition-colors cursor-pointer"
            >
              Переместить сборки
            </button>
            <button
              onClick={() => void api.openPath(instancesDir).catch(() => {})}
              className="px-3 py-2 rounded-lg bg-riv-surface-light border border-riv-border text-riv-text-muted text-xs font-medium hover:text-riv-text transition-colors cursor-pointer"
            >
              Открыть
            </button>
          </div>
          <p className="text-[11px] leading-relaxed text-riv-text-muted/70">
            При смене пути существующие сборки переезжают автоматически. Путь можно указать полностью или относительно папки лаунчера.
          </p>
        </Section>

        {/* Инструменты */}
        <Section
          title="Инструменты"
          icon={
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M11.42 15.17L17.25 21A2.652 2.652 0 0021 17.25l-5.877-5.877M11.42 15.17l2.496-3.03c.317-.384.74-.626 1.208-.766M11.42 15.17l-4.655 5.653a2.548 2.548 0 11-3.586-3.586l6.837-5.63m5.108-.233c.55-.164 1.163-.188 1.743-.14a4.5 4.5 0 004.486-6.336l-3.276 3.277a3.004 3.004 0 01-2.25-2.25l3.276-3.276a4.5 4.5 0 00-6.336 4.486c.091 1.076-.071 2.264-.904 2.95l-.102.085" />
            </svg>
          }
        >
          <button
            onClick={openConsole}
            className="w-full px-4 py-2.5 rounded-xl bg-riv-surface-light border border-riv-border
                       text-riv-text-muted hover:text-riv-text hover:border-riv-text-muted
                       transition-all duration-200 text-sm font-medium cursor-pointer active:scale-[0.98]
                       flex items-center justify-center gap-2"
          >
            <svg className="w-[18px] h-[18px]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8 9l3 3-3 3m5 0h3M5 20h14a2 2 0 002-2V6a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
            Консоль Minecraft
            {minecraftLogs.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-green-500/20 text-green-400 text-[10px] font-bold tabular-nums">
                {minecraftLogs.length}
              </span>
            )}
          </button>
          <button
            onClick={() => api.openLauncherFolder().catch(() => {})}
            className="w-full px-4 py-2.5 rounded-xl bg-riv-surface-light border border-riv-border
                       text-riv-text-muted hover:text-riv-text hover:border-riv-text-muted
                       transition-all duration-200 text-sm font-medium cursor-pointer active:scale-[0.98]
                       flex items-center justify-center gap-2"
          >
            <svg className="w-[18px] h-[18px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" />
            </svg>
            Папка лаунчера
          </button>
          <ToggleRow
            label="Консоль при запуске игры"
            hint="Открывать консоль автоматически, когда Minecraft стартует"
            checked={showConsole}
            onChange={setShowConsole}
          />
          <button
            onClick={() => {
              restartTour();
              close();
            }}
            className="w-full px-4 py-2.5 rounded-xl bg-riv-surface-light border border-riv-border
                       text-riv-text-muted hover:text-riv-text hover:border-riv-text-muted
                       transition-all duration-200 text-sm font-medium cursor-pointer active:scale-[0.98]
                       flex items-center justify-center gap-2"
          >
            <svg className="w-[18px] h-[18px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M4.26 10.147a60.436 60.436 0 00-.491 6.347A48.627 48.627 0 0112 20.904a48.627 48.627 0 018.232-4.41 60.46 60.46 0 00-.491-6.347m-15.482 0a50.57 50.57 0 00-2.658-.813A59.905 59.905 0 0112 3.493a59.902 59.902 0 0110.4 5.165c-.864.24-1.757.405-2.658.814m-15.482 0A50.697 50.697 0 0112 13.489a50.702 50.702 0 017.74-3.342M6.75 15a.75.75 0 100-1.5.75.75 0 000 1.5zm0 0v-3.675A55.378 55.378 0 0112 8.443m-7.007 2.492A55.352 55.352 0 0112 13.489" />
            </svg>
            Пройти обучение заново
          </button>
          {/* Сброс: первый клик взводит кнопку, второй — сбрасывает.
              Аккаунт, сборки, аддоны и статистика остаются на месте. */}
          <button
            onClick={() => {
              if (!resetArmed) {
                setResetArmed(true);
                return;
              }
              setResetArmed(false);
              void resetSettings();
              close();
            }}
            onBlur={() => setResetArmed(false)}
            className={`w-full px-4 py-2.5 rounded-xl border transition-all duration-200 text-sm font-medium cursor-pointer active:scale-[0.98]
                        flex items-center justify-center gap-2 ${
                          resetArmed
                            ? 'bg-red-500/20 border-red-500/50 text-red-300'
                            : 'bg-red-500/10 border-red-500/30 text-red-400 hover:bg-red-500/20'
                        }`}
          >
            <svg className="w-[18px] h-[18px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182m0-4.991v4.99" />
            </svg>
            {resetArmed ? 'Нажмите ещё раз для сброса' : 'Сбросить настройки'}
          </button>
          <div className="text-[11px] leading-relaxed text-riv-text-muted/70">
            Сбросятся память (подберётся автоматически под вашу систему), аргументы запуска,
            консоль, внешний вид, скрытые сборки и порядок иконок. Аккаунт, установленные сборки,
            аддоны и статистика не удаляются.
          </div>
        </Section>
      </div>

      <div className="flex gap-3 pt-1">
        <button
          onClick={close}
          className="flex-1 px-4 py-2.5 rounded-xl border border-riv-border text-riv-text-muted hover:text-riv-text hover:border-riv-text-muted transition-all duration-200 text-sm font-medium cursor-pointer active:scale-[0.98]"
        >
          Отмена
        </button>
        <button
          onClick={handleSave}
          className="btn-shine flex-1 px-4 py-2.5 rounded-xl bg-riv-yellow text-riv-on-accent font-bold text-sm hover:bg-yellow-400 transition-all duration-200 cursor-pointer active:scale-[0.98]"
        >
          Сохранить
        </button>
      </div>

      <div className="text-center">
        <span className="text-xs text-riv-text-muted">
          Riv Launcher {launcherVersion}
          {PRE_RELEASE ? ' Pre-Release' : ''} by Grephteam
        </span>
      </div>
    </Modal>
  );
}