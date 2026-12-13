import { useState } from 'react';
import type { CSSProperties } from 'react';
import { useLauncherStore } from '../store';
import { api } from '../api';
import { CircularProgress } from './ProgressCard';
import Modal from './ui/Modal';
import type { Addon, AddonMod } from '../types';
import AssetImage from './ui/AssetImage';

type AddonStatus = { ok: boolean; message: string };

export default function AddonsModal({ open }: { open: boolean }) {
  const setShowAddons = useLauncherStore((s) => s.setShowAddons);
  const selectedPack = useLauncherStore((s) => s.getSelectedPack());
  const settings = useLauncherStore((s) => s.settings);
  const installAddonFromStore = useLauncherStore((s) => s.installAddon);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statuses, setStatuses] = useState<Record<string, AddonStatus | null>>({});
  const [modsOpenId, setModsOpenId] = useState<string | null>(null);
  const [modsCache, setModsCache] = useState<Record<string, AddonMod[]>>({});
  const [modsLoading, setModsLoading] = useState(false);

  if (!selectedPack) return null;

  const addons: Addon[] = selectedPack.addons || [];
  const installed = settings.installedAddons?.[selectedPack.id] || [];

  const toggleModsPanel = async (addon: Addon) => {
    if (modsOpenId === addon.id) {
      setModsOpenId(null);
      return;
    }
    setModsOpenId(addon.id);
    if (!modsCache[addon.id]) {
      setModsLoading(true);
      try {
        const list = await api.getAddonMods(selectedPack.id, addon.id);
        setModsCache((prev) => ({ ...prev, [addon.id]: list }));
      } catch (e: any) {
        setStatuses((prev) => ({
          ...prev,
          [addon.id]: { ok: false, message: e?.message || String(e) },
        }));
      } finally {
        setModsLoading(false);
      }
    }
  };

  const toggleMod = async (addon: Addon, mod: AddonMod) => {
    const nextEnabled = !mod.enabled;
    setModsCache((prev) => ({
      ...prev,
      [addon.id]: prev[addon.id].map((m) =>
        m.relPath === mod.relPath ? { ...m, enabled: nextEnabled } : m,
      ),
    }));
    try {
      await api.setAddonModEnabled(selectedPack.id, addon.id, mod.relPath, nextEnabled);
    } catch (e: any) {
      setModsCache((prev) => ({
        ...prev,
        [addon.id]: prev[addon.id].map((m) =>
          m.relPath === mod.relPath ? { ...m, enabled: !nextEnabled } : m,
        ),
      }));
      setStatuses((prev) => ({
        ...prev,
        [addon.id]: { ok: false, message: e?.message || String(e) },
      }));
    }
  };

  const installAddon = async (addon: Addon) => {
    setBusyId(addon.id);
    setStatuses((prev) => ({ ...prev, [addon.id]: null }));
    try {
      await installAddonFromStore(selectedPack.id, addon.id);
      if (modsCache[addon.id]) {
        try {
          const list = await api.getAddonMods(selectedPack.id, addon.id);
          setModsCache((prev) => ({ ...prev, [addon.id]: list }));
        } catch {}
      }
      setStatuses((prev) => ({
        ...prev,
        [addon.id]: { ok: true, message: installed.includes(addon.id) ? 'Аддон обновлён' : 'Аддон установлен' },
      }));
    } catch (e: any) {
      setStatuses((prev) => ({
        ...prev,
        [addon.id]: { ok: false, message: e?.message || String(e) },
      }));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => setShowAddons(false)}
      zIndex={60}
      cardClassName="w-[720px] max-w-[92vw] max-h-[85vh] rounded-2xl glass border border-riv-border p-6 flex flex-col"
    >
      <div className="flex items-center justify-between mb-5">
        <div>
          <h2 className="text-lg font-bold text-riv-text">Аддоны</h2>
          <div className="text-xs text-riv-text-muted mt-0.5">{selectedPack.name}</div>
        </div>
        <div className="flex items-start gap-3">
          <button
            onClick={() =>
              api.openExternal(
                'https://riv-craft.gitbook.io/rivcraft.ru/rules/mods/allowed-mods',
              )
            }
            className="cursor-pointer group self-start mt-1"
            title="Открыть вики"
          >
            <span className="px-3 py-2 rounded-lg bg-riv-surface-light border border-riv-border group-hover:border-riv-text-muted transition-colors text-riv-text-muted group-hover:text-riv-accent-text text-[11px] font-semibold whitespace-nowrap">
              Добавить свой аддон
            </span>
          </button>
          <button
            onClick={() => setShowAddons(false)}
            className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-riv-surface-light transition-all duration-200 text-riv-text-muted hover:text-riv-text border border-transparent hover:border-riv-border cursor-pointer active:scale-90 self-start mt-0.5"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>

      {addons.length === 0 ? (
        <div className="py-10 text-center text-sm text-riv-text-muted">
          Для этой сборки пока нет аддонов
        </div>
      ) : (
        <div className="overflow-y-auto grid grid-cols-2 gap-3 pr-1 flex-1">
          {addons.map((addon, addonIndex) => {
            const isInstalled = installed.includes(addon.id);
            const status = statuses[addon.id];
            const busy = busyId === addon.id;
            return (
              <div
                key={addon.id}
                style={{ '--i': addonIndex } as CSSProperties}
                className="stagger-up rounded-xl bg-riv-surface-light border border-riv-border overflow-hidden flex flex-col
                           transition-colors duration-200 hover:border-riv-text-muted/50"
              >
                <div className="relative h-28 bg-gradient-to-br from-riv-surface-light to-riv-dark overflow-hidden">
                  {addon.banner ? (
                    <AssetImage
                      src={addon.banner}
                      alt=""
                      className="banner-img w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03] hover:scale-[1.03]"
                      draggable={false}
                    />
                  ) : (
                    <div className="absolute inset-0 flex items-center justify-center text-riv-text-muted/40">
                      <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M11.42 15.17L17.25 21A2.652 2.652 0 0021 17.25l-5.877-5.877M11.42 15.17l2.496-3.03c.317-.384.74-.626 1.208-.766M11.42 15.17l-4.655 5.653a2.548 2.548 0 11-3.586-3.586l6.837-5.63m5.108-.233c.55-.164 1.163-.188 1.743-.14a4.5 4.5 0 004.486-6.336l-3.276 3.277a3.004 3.004 0 01-2.25-2.25l3.276-3.276a4.5 4.5 0 00-6.336 4.486c.091 1.076-.071 2.264-.904 2.95l-.102.085m-1.745 1.437L5.909 7.5H4.5L2.25 3.75l1.5-1.5L7.5 4.5v1.409l4.26 4.26m-1.745 1.437l1.745-1.437m6.615 8.206L15.75 15.75M4.867 19.125h.008v.008h-.008v-.008z" />
                      </svg>
                    </div>
                  )}
                  {isInstalled && !busy && (
                    <span className="absolute top-2 right-2 px-2 py-0.5 rounded-md bg-green-500/90 text-white text-[10px] font-bold">
                      УСТАНОВЛЕН
                    </span>
                  )}
                </div>

                <div className="p-3.5 space-y-2.5 flex flex-col flex-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-sm font-semibold text-riv-text truncate">{addon.name}</span>
                    {addon.author && (
                      <span className="px-1.5 py-0.5 rounded-md bg-riv-accent/10 text-riv-accent-text text-[10px] font-bold border border-riv-accent/20 flex-shrink-0 truncate">
                        {addon.author}
                      </span>
                    )}
                  </div>
                  {addon.description && (
                    <div className="text-xs text-riv-text-muted leading-snug line-clamp-2">{addon.description}</div>
                  )}

                  <div className="mt-auto pt-1 space-y-1.5">
                    {status && (
                      <div className={`text-xs animate-content-in ${status.ok ? 'text-green-400' : 'text-red-400'}`}>
                        {status.message}
                      </div>
                    )}
                    <button
                      onClick={() => installAddon(addon)}
                      disabled={busyId !== null}
                      className={`
                        w-full py-2 rounded-lg text-xs font-bold transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2
                        ${isInstalled
                          ? 'bg-riv-surface border border-riv-border text-riv-text-muted hover:text-riv-text hover:border-riv-text-muted'
                          : 'btn-shine bg-riv-accent text-riv-on-accent hover:bg-riv-accent-hover active:scale-95'
                        }
                      `}
                    >
                      {busy ? (
                        <>
                          <CircularProgress percent={0} indeterminate size={14} strokeWidth={3} className="text-current" />
                          Скачивание...
                        </>
                      ) : isInstalled ? (
                        'Переустановить'
                      ) : (
                        'Установить'
                      )}
                    </button>
                    {isInstalled && !busy && (
                      <button
                        onClick={() => toggleModsPanel(addon)}
                        className="w-full py-1.5 rounded-lg text-[11px] text-riv-text-muted hover:text-riv-text transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <svg
                          className={`w-3 h-3 transition-transform duration-300 ${modsOpenId === addon.id ? 'rotate-180' : ''}`}
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                          strokeWidth={2}
                        >
                          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                        </svg>
                        Настроить моды
                      </button>
                    )}
                  </div>
                </div>

                {/* Панель модов: раскрывается анимацией grid-rows */}
                <div
                  className={`grid transition-[grid-template-rows] duration-300 ease-out ${
                    modsOpenId === addon.id ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
                  }`}
                >
                  <div className="overflow-hidden min-h-0">
                    <div className="border-t border-riv-border bg-riv-dark/40 p-3 space-y-1 max-h-52 overflow-y-auto">
                      {modsLoading && !modsCache[addon.id] ? (
                        <div className="flex justify-center py-3">
                          <CircularProgress percent={0} indeterminate size={18} strokeWidth={3} className="text-riv-accent-text" />
                        </div>
                      ) : (modsCache[addon.id] || []).length === 0 ? (
                        <div className="text-xs text-riv-text-muted text-center py-2">
                          В этом аддоне нет модов (.jar)
                        </div>
                      ) : (
                        (modsCache[addon.id] || []).map((mod) => (
                          <label
                            key={mod.relPath}
                            className="flex items-center gap-2.5 px-2 py-1.5 rounded-lg hover:bg-white/5 transition-colors cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={mod.enabled}
                              onChange={() => toggleMod(addon, mod)}
                              className="w-3.5 h-3.5 accent-riv-accent flex-shrink-0 cursor-pointer"
                            />
                            <span
                              className={`text-xs truncate ${
                                mod.enabled ? 'text-riv-text' : 'text-riv-text-muted line-through'
                              }`}
                              title={mod.fileName}
                            >
                              {mod.fileName}
                            </span>
                            {!mod.enabled && (
                              <span className="ml-auto text-[9px] font-bold text-riv-text-muted/60 uppercase tracking-wider flex-shrink-0">
                                выкл
                              </span>
                            )}
                          </label>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="text-[10px] leading-relaxed text-riv-text-muted/70 pt-4">
        Файлы из архива (mods, resourcepacks и т.д.) распаковываются в папку сборки: папки{' '}
        <span className="font-mono">mods</span>, <span className="font-mono">config</span> должны лежать
        в корне архива. При обновлении сборки установленные аддоны ставятся заново.
      </div>
    </Modal>
  );
}