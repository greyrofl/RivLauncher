import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { ReactSkinview3d } from 'react-skinview3d';
import type { SkinViewer } from 'skinview3d';
import { useLauncherStore } from '../store';
import { api } from '../api';
import Modal from './ui/Modal';
import { invalidateSkinCache } from './SkinHead';
import defaultSkin from '../assets/default-skin.png';

type SkinModel = 'classic' | 'slim';

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function getImageSize(dataUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.width, height: img.height });
    img.onerror = () => reject(new Error('Не удалось прочитать картинку'));
    img.src = dataUrl;
  });
}

export default function CustomizeSkinModal({ open }: { open: boolean }) {
  const account = useLauncherStore((s) => s.account);
  const setShowCustomizeSkin = useLauncherStore((s) => s.setShowCustomizeSkin);

  const [skinUrl, setSkinUrl] = useState<string | null>(null);
  const [capeUrl, setCapeUrl] = useState<string | null>(null);
  const [model, setModel] = useState<SkinModel>('classic');
  const [modelPopupOpen, setModelPopupOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; message: string } | null>(null);
  // Ник официального (лицензионного) аккаунта, с которого копируем скин
  const [officialNick, setOfficialNick] = useState('');
  const skinFileInputRef = useRef<HTMLInputElement>(null);
  const viewerRef = useRef<SkinViewer | null>(null);

  const fetchServerTextures = useCallback(async () => {
    if (!account) return;
    try {
      const textures = await api.fetchPlayerTextures(account.id);
      setSkinUrl(textures.skinUrl ?? null);
      setCapeUrl(textures.capeUrl ?? null);
      if (textures.skinModel === 'slim') setModel('slim');
      else if (textures.skinModel === 'default') setModel('classic');
    } catch (err) {
      console.log('fetch textures error:', err);
    }
  }, [account]);

  useEffect(() => {
    fetchServerTextures();
  }, [fetchServerTextures]);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    viewer.loadSkin(skinUrl || defaultSkin, { model: model === 'slim' ? 'slim' : 'default' });
  }, [skinUrl, model]);

  // Плащ игрока только показываем (изменить его в лаунчере нельзя)
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    if (capeUrl) viewer.loadCape(capeUrl);
    else viewer.resetCape();
  }, [capeUrl]);

  useEffect(
    () => () => {
      viewerRef.current?.dispose();
      viewerRef.current = null;
    },
    [],
  );

  const handleModelSelect = (next: SkinModel) => {
    setModel(next);
    setModelPopupOpen(false);
    skinFileInputRef.current?.click();
  };

  const handleSkinFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !account) return;
    if (!file.name.toLowerCase().endsWith('.png') && file.type !== 'image/png') {
      setStatus({ ok: false, message: 'Нужно выбрать PNG-файл' });
      return;
    }
    setUploading(true);
    setStatus(null);
    try {
      const dataUrl = await fileToDataUrl(file);
      const { width, height } = await getImageSize(dataUrl);
      if (width !== 64 || (height !== 64 && height !== 32)) {
        setStatus({ ok: false, message: 'Скин должен быть размером 64×64 или 64×32' });
        return;
      }
      setSkinUrl(dataUrl);

      const buf = await file.arrayBuffer();
      await api.uploadSkin({
        accessToken: account.accessToken,
        uuid: account.id,
        model: model === 'slim' ? 'slim' : undefined,
        fileBytes: Array.from(new Uint8Array(buf)),
      });
      await fetchServerTextures();
      // Скин сменился — сбрасываем кэш, чтобы голова в плите аккаунта обновилась
      invalidateSkinCache(account.id);
      setStatus({ ok: true, message: 'Скин загружен' });
    } catch (err: any) {
      console.log('skin upload error:', err);
      setStatus({ ok: false, message: err?.message || String(err) });
    } finally {
      setUploading(false);
    }
  };

  /** Скин официального (лицензионного) аккаунта по нику: Mojang → Drasl. */
  const handleImportOfficial = async () => {
    if (!account) return;
    const nick = officialNick.trim();
    if (!nick) return;
    setUploading(true);
    setStatus(null);
    try {
      const importedModel = await api.importOfficialSkin({
        accessToken: account.accessToken,
        uuid: account.id,
        nickname: nick,
      });
      setModel(importedModel === 'slim' ? 'slim' : 'classic');
      await fetchServerTextures();
      invalidateSkinCache(account.id);
      setStatus({ ok: true, message: `Скин игрока ${nick} установлен` });
      setOfficialNick('');
    } catch (err: any) {
      console.log('official skin import error:', err);
      setStatus({ ok: false, message: err?.message || String(err) });
    } finally {
      setUploading(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => setShowCustomizeSkin(false)}
      zIndex={60}
      cardClassName="w-[328px] mx-4 rounded-2xl glass border border-riv-border p-6 space-y-5"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold text-riv-text">Настройка скина</h2>
        <button
          onClick={() => setShowCustomizeSkin(false)}
          className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-riv-surface-light transition-all duration-200 text-riv-text-muted hover:text-riv-text border border-transparent hover:border-riv-border cursor-pointer active:scale-90"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      <div className="flex flex-col items-center gap-4">
        <div className="rounded-xl bg-riv-surface-light border border-riv-border overflow-hidden flex items-center justify-center">
          <ReactSkinview3d
            skinUrl={skinUrl || defaultSkin}
            capeUrl={capeUrl || undefined}
            width={280}
            height={360}
            className="w-full h-full"
            onReady={({ viewer }) => {
              viewerRef.current = viewer;
              viewer.autoRotate = true;
              viewer.autoRotateSpeed = 1.5;
            }}
          />
        </div>

        <div className="relative w-[280px]">
          <button
            onClick={() => setModelPopupOpen((v) => !v)}
            disabled={uploading}
            className="w-full px-3 py-2 rounded-lg bg-riv-accent text-riv-on-accent font-bold text-xs hover:bg-riv-accent-hover active:scale-95 transition-all duration-200 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {uploading ? 'Загрузка...' : 'Сменить скин (PNG, 64×64)'}
          </button>

          {modelPopupOpen && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setModelPopupOpen(false)} />
              <div className="absolute bottom-full left-0 right-0 mb-2 z-20 rounded-xl bg-riv-surface border border-riv-border p-1.5 space-y-1 animate-menu-in"
                   style={{ transformOrigin: 'bottom center' }}>
                <button
                  onClick={() => handleModelSelect('classic')}
                  className={`w-full px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer border ${
                    model === 'classic'
                      ? 'bg-riv-accent/15 text-riv-accent-text border-riv-accent/40'
                      : 'bg-riv-dark text-riv-text-muted border-riv-border hover:text-riv-text'
                  }`}
                >
                  Classic
                </button>
                <button
                  onClick={() => handleModelSelect('slim')}
                  className={`w-full px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer border ${
                    model === 'slim'
                      ? 'bg-riv-accent/15 text-riv-accent-text border-riv-accent/40'
                      : 'bg-riv-dark text-riv-text-muted border-riv-border hover:text-riv-text'
                  }`}
                >
                  Slim
                </button>
              </div>
            </>
          )}
        </div>

        <input
          ref={skinFileInputRef}
          type="file"
          accept="image/png"
          className="hidden"
          onChange={handleSkinFile}
        />

        {/* Скин с официального (лицензионного) аккаунта по нику */}
        <div className="w-[280px] space-y-1.5">
          <div className="flex gap-2">
            <input
              value={officialNick}
              onChange={(e) => setOfficialNick(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleImportOfficial();
              }}
              placeholder="Ник с лицензии"
              autoComplete="off"
              disabled={uploading}
              className="min-w-0 flex-1 px-3 py-2 rounded-lg bg-riv-surface-light border border-riv-border text-riv-text text-xs outline-none
                         focus:border-riv-accent focus:ring-2 focus:ring-riv-accent/20 transition-all duration-200 disabled:opacity-50"
            />
            <button
              onClick={() => void handleImportOfficial()}
              disabled={uploading || !officialNick.trim()}
              title="Установить скин этого игрока из официального лаунчера"
              className="px-3 py-2 rounded-lg bg-riv-surface-light border border-riv-border text-riv-text-muted
                         hover:text-riv-text hover:border-riv-text-muted transition-all duration-200 text-xs font-medium
                         cursor-pointer active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Установить
            </button>
          </div>
          <p className="text-center text-[10px] leading-tight text-riv-text-muted">
            Введите ник игрока из официального лаунчера — его скин установится вам
          </p>
        </div>

        {status && (
          <div
            className={`text-xs whitespace-pre-line text-center animate-content-in ${
              status.ok ? 'text-green-400' : 'text-red-400'
            }`}
          >
            {status.message}
          </div>
        )}
      </div>
    </Modal>
  );
}
