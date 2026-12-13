import { useId, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLauncherStore } from '../store';
import { ACCENTS, getAccent, accentContrast, applyAccent } from '../accents';
import type { AccentButtonTone, CustomAccent } from '../types';
import Modal from './ui/Modal';
import Toggle from './ui/Toggle';

/** HSL → RGB */
function hslToRgb(h: number, s: number, l: number): string {
  s /= 100;
  l /= 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if (h < 60) { r = c; g = x; }
  else if (h < 120) { r = x; g = c; }
  else if (h < 180) { g = c; b = x; }
  else if (h < 240) { g = x; b = c; }
  else if (h < 300) { r = x; b = c; }
  else { r = c; b = x; }
  return `${Math.round((r + m) * 255)} ${Math.round((g + m) * 255)} ${Math.round((b + m) * 255)}`;
}

/** RGB → HSL */
function rgbToHsl(rgb: string): [number, number, number] {
  let [r, g, b] = rgb.split(' ').map(Number);
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, Math.round(l * 100)];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
  else if (max === g) h = ((b - r) / d + 2) * 60;
  else h = ((r - g) / d + 4) * 60;
  return [Math.round(h), Math.round(s * 100), Math.round(l * 100)];
}

/**
 * Меню своего цвета: черновик виден сразу, но записывается на диск
 * только после «Готово» или «Сохранить».
 */
function CustomColorEditor({
  open,
  initialRgb,
  initialButtonTone,
  onClose,
  onSave,
}: {
  open: boolean;
  initialRgb: string;
  initialButtonTone?: AccentButtonTone;
  onClose: () => void;
  onSave: (color: CustomAccent) => void;
}) {
  const [{ hue, sat, rgb }, setColor] = useState(() => {
    const [hue, sat] = rgbToHsl(initialRgb);
    return { hue, sat, rgb: initialRgb };
  });
  const [buttonTone, setButtonTone] = useState(initialButtonTone);
  const [name, setName] = useState('');
  const titleId = useId();
  const white = accentContrast(rgb, buttonTone) === '#FFFFFF';
  const tone: AccentButtonTone = white ? 'white' : 'black';

  const changeColor = (hue: number, sat: number) => setColor({ hue, sat, rgb: hslToRgb(hue, sat, 55) });

  useLayoutEffect(() => {
    if (open) applyAccent(rgb, tone);
  }, [open, rgb, tone]);

  useLayoutEffect(() => {
    if (!open) return;
    return () => {
      const { accent, settings } = useLauncherStore.getState();
      applyAccent(accent, settings.accentButtonTone);
    };
  }, [open]);

  const apply = () => {
    if (rgb !== initialRgb || buttonTone !== initialButtonTone) {
      useLauncherStore.getState().setAccent(rgb, tone);
    }
    onClose();
  };

  const save = () => {
    if (!name.trim()) return;
    onSave({ name: name.trim(), rgb, buttonTone: tone });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="space-y-4"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        onClose();
      }}
    >
      <div className="flex items-center justify-between">
        <h3 id={titleId} className="text-sm font-bold text-riv-text">Свой цвет</h3>
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть выбор цвета"
          className="w-7 h-7 rounded-lg flex items-center justify-center text-riv-text-muted hover:text-riv-text hover:bg-riv-surface-light transition-all duration-200 cursor-pointer active:scale-90"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
        </button>
      </div>

      <label className="block">
        <span className="block text-[10px] text-riv-text-muted mb-1">Оттенок: {hue}°</span>
        <input
          type="range"
          min={0}
          max={360}
          value={hue}
          onChange={(e) => changeColor(Number(e.target.value), sat)}
          className="riv-range"
          style={{
            background: 'linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)',
          }}
        />
      </label>

      <label className="block">
        <span className="block text-[10px] text-riv-text-muted mb-1">Насыщенность: {sat}%</span>
        <input
          type="range"
          min={0}
          max={100}
          value={sat}
          onChange={(e) => changeColor(hue, Number(e.target.value))}
          className="riv-range"
          style={{
            background: `linear-gradient(to right, hsl(${hue},0%,55%), hsl(${hue},100%,55%))`,
          }}
        />
      </label>

      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-riv-text">Текст и значки на кнопках</p>
          <p className="mt-0.5 text-xs text-riv-text-muted">{white ? 'Белый цвет' : 'Чёрный цвет'}</p>
        </div>
        <Toggle label="Белый текст и значки на кнопках" checked={white} onChange={(v) => setButtonTone(v ? 'white' : 'black')} />
      </div>

      <div className="flex items-center gap-2">
        <span className="shrink-0 rounded-lg bg-riv-accent text-riv-on-accent px-3 py-1.5 text-xs font-bold">
          ▶ Играть
        </span>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') save(); }}
          aria-label="Название цвета"
          placeholder="Название цвета…"
          className="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-riv-surface-light border border-riv-border text-riv-text text-xs outline-none focus:border-riv-accent focus:ring-2 focus:ring-riv-accent/20 transition-all duration-200"
          autoFocus
        />
      </div>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={apply}
          className="flex-1 py-2 rounded-xl border border-riv-border text-riv-text-muted hover:text-riv-text text-xs font-medium cursor-pointer transition-colors duration-200 hover:border-riv-text-muted"
        >
          Готово
        </button>
        <button
          type="button"
          onClick={save}
          disabled={!name.trim()}
          className="flex-1 py-2 rounded-xl bg-riv-accent text-riv-on-accent font-bold text-xs hover:bg-riv-accent-hover transition-all duration-200 cursor-pointer active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          Сохранить
        </button>
      </div>
    </div>
  );
}

/** Основной компонент выбора акцента: пресеты и сохранённые цвета */
export default function AccentPicker() {
  const accent = useLauncherStore((s) => s.accent);
  const saveSettings = useLauncherStore((s) => s.saveSettings);
  const setAccent = useLauncherStore((s) => s.setAccent);
  const fullSettings = useLauncherStore((s) => s.settings);

  const customAccents = fullSettings.customAccents || [];
  const activeRgb = getAccent(accent).rgb;
  const activeTone = fullSettings.accentButtonTone;

  const [showCustom, setShowCustom] = useState(false);
  const [deleteIndex, setDeleteIndex] = useState<number | null>(null);

  const handleSaveCustom = (color: CustomAccent) => {
    const { settings } = useLauncherStore.getState();
    void saveSettings({
      ...settings,
      customAccents: [...(settings.customAccents ?? []), color],
      accentColor: color.rgb,
      accentButtonTone: color.buttonTone,
    });
  };

  const confirmDelete = () => {
    if (deleteIndex !== null) {
      const newCustom = customAccents.filter((_, i) => i !== deleteIndex);
      saveSettings({ ...fullSettings, customAccents: newCustom });
      setDeleteIndex(null);
    }
  };

  return (
    <div className="space-y-3">
      <label className="block text-sm text-riv-text-muted">Акцентный цвет</label>

      {/* Пресеты + сохранённые цвета + кнопка «+» */}
      <div className="flex items-center gap-2 flex-wrap">
        {ACCENTS.map((a) => {
          const isActive = !activeTone && a.rgb === activeRgb;
          return (
            <button
              key={a.id}
              onClick={() => setAccent(a.id)}
              title={a.name}
              style={{ backgroundColor: `rgb(${a.rgb})` }}
              className={`w-8 h-8 rounded-full flex items-center justify-center transition-all duration-200 cursor-pointer active:scale-90
                ${isActive ? 'ring-2 ring-offset-2 ring-white/70 ring-offset-riv-surface' : 'opacity-70 hover:opacity-100 hover:scale-105'}`}
            >
              {isActive && (
                <svg
                  className="w-3.5 h-3.5"
                  style={{ color: accentContrast(a.rgb) }}
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={3}
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
              )}
            </button>
          );
        })}

        {/* Сохранённые цвета */}
        {customAccents.map((ca, i) => {
          const isActive = ca.rgb === activeRgb && ca.buttonTone === activeTone;
          return (
            <div key={i} className="relative group">
              <button
                onClick={() => setAccent(ca.rgb, ca.buttonTone)}
                title={ca.name}
                style={{ backgroundColor: `rgb(${ca.rgb})` }}
                className={`w-8 h-8 rounded-full flex items-center justify-center transition-all duration-200 cursor-pointer active:scale-90
                  ${isActive ? 'ring-2 ring-offset-2 ring-white/70 ring-offset-riv-surface' : 'opacity-70 hover:opacity-100 hover:scale-105'}`}
              >
                {isActive && (
                  <svg
                    className="w-3.5 h-3.5"
                    style={{ color: accentContrast(ca.rgb, ca.buttonTone) }}
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={3}
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                )}
              </button>
              <button
                onClick={(e) => { e.stopPropagation(); setDeleteIndex(i); }}
                className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-500 text-white text-[8px] flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
              >
                x
              </button>
            </div>
          );
        })}

        {/* Кнопка + — меню своего цвета */}
        <button
          onClick={() => setShowCustom(true)}
          title="Свой цвет"
          className="w-8 h-8 rounded-full bg-riv-surface-light border border-riv-border text-riv-text-muted hover:text-riv-text flex items-center justify-center transition-all cursor-pointer hover:scale-105 active:scale-95"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
          </svg>
        </button>
      </div>

      <Modal
        open={deleteIndex !== null}
        onClose={() => setDeleteIndex(null)}
        zIndex={80}
        cardClassName="w-full max-w-xs mx-4 rounded-2xl glass border border-riv-border p-5 space-y-4"
      >
        <div className="text-sm font-bold text-riv-text text-center">Удалить цвет?</div>
        <div className="text-xs text-riv-text-muted text-center">
          «{customAccents[deleteIndex ?? 0]?.name}» будет удалён из ваших цветов
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => setDeleteIndex(null)}
            className="flex-1 py-2 rounded-xl border border-riv-border text-riv-text-muted hover:text-riv-text text-xs font-medium cursor-pointer transition-colors duration-200 hover:border-riv-text-muted"
          >
            Отмена
          </button>
          <button
            onClick={confirmDelete}
            className="flex-1 py-2 rounded-xl bg-red-500 text-white font-bold text-xs hover:bg-red-600 cursor-pointer transition-colors duration-200 active:scale-95"
          >
            Удалить
          </button>
        </div>
      </Modal>

      {createPortal(
        <Modal
          open={showCustom}
          onClose={() => setShowCustom(false)}
          zIndex={80}
          cardClassName="w-full max-w-sm mx-4 rounded-2xl glass border border-riv-border p-5"
        >
          <CustomColorEditor
            open={showCustom}
            initialRgb={activeRgb}
            initialButtonTone={activeTone}
            onClose={() => setShowCustom(false)}
            onSave={handleSaveCustom}
          />
        </Modal>,
        document.body,
      )}
    </div>
  );
}
