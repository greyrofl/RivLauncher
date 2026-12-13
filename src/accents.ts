import type { AccentButtonTone } from './types';

export interface Accent {
  id: string;
  name: string;
  /** «R G B» без функции rgb() — в таком виде Tailwind сам подставляет alpha. */
  rgb: string;
  /** Чуть светлее основного: hover у акцентных кнопок. */
  hoverRgb: string;
}

export const ACCENTS: Accent[] = [
  { id: 'lime', name: 'Лаймовый', rgb: '132 204 22', hoverRgb: '163 230 53' },
  { id: 'yellow', name: 'Жёлтый', rgb: '255 224 0', hoverRgb: '255 236 92' },
  { id: 'pink', name: 'Мягко-розовый', rgb: '244 168 200', hoverRgb: '249 191 216' },
  { id: 'clay', name: 'Бежево-красный', rgb: '214 124 100', hoverRgb: '226 146 124' },
  { id: 'white', name: 'Белый', rgb: '255 255 255', hoverRgb: '224 224 224' },
  { id: 'black', name: 'Чёрный', rgb: '0 0 0', hoverRgb: '42 42 52' },
];

export const DEFAULT_ACCENT: string = 'lime';

/** Относительная яркость цвета «R G B» по WCAG. */
function relativeLuminance(rgb: string): number {
  const lin = rgb
    .split(' ')
    .map(Number)
    .map((c) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

/**
 * Цвет текста на акцентном фоне — для читаемости: на светлых акцентах
 * (включая белый) тёмный текст, на тёмных (включая чёрный) — белый.
 * Порог 0.2 — точка, где оба варианта дают контраст ~4.5:1.
 */
export function accentContrast(rgb: string, buttonTone?: AccentButtonTone): string {
  if (buttonTone === 'white') return '#FFFFFF';
  if (buttonTone === 'black') return '#000000';
  return relativeLuminance(rgb) > 0.2 ? '#0A0A0F' : '#FFFFFF';
}

/** Акцент по id; на неизвестное значение — проверяем пресет, иначе RGB строку. */
export function getAccent(id: string | undefined): Accent {
  if (!id) return ACCENTS[0];
  const preset = ACCENTS.find((a) => a.id === id);
  if (preset) return preset;
  // Если строка вида "R G B" — это кастомный цвет
  if (/^\d+ \d+ \d+$/.test(id)) {
    const [r, g, b] = id.split(' ').map(Number);
    const lr = Math.min(255, Math.round(r * 0.82));
    const lg = Math.min(255, Math.round(g * 0.82));
    const lb = Math.min(255, Math.round(b * 0.82));
    return { id, name: 'Кастомный', rgb: id, hoverRgb: `${lr} ${lg} ${lb}` };
  }
  return ACCENTS[0];
}

/**
 * «Читаемый» вариант акцента для текста, иконок и тонких рамок на тёмном фоне.
 * Светлые акценты используем как есть; очень тёмные (чёрный, тёмные кастомные)
 * осветляем до заметного серого оттенка — иначе text-riv-accent на тёмном фоне
 * становится невидимым. Эффект «инверсии белой версии»: у чёрного акцента
 * читаемыми элементами занимается светло-серый, как у белого — тёмный.
 */
export function accentReadableRgb(rgb: string): string {
  if (relativeLuminance(rgb) >= 0.15) return rgb;
  const mix = 0.7; // насколько сильно тянем к белому
  return rgb
    .split(' ')
    .map((c) => Math.round(Number(c) + (255 - Number(c)) * mix))
    .join(' ');
}

/**
 * Записывает акцент в css-переменные на <html>.
 *
 * Классы вида text-riv-accent, bg-riv-accent/20, border-riv-accent/40 читают эти
 * переменные через tailwind.config, поэтому цвет меняется во всём интерфейсе
 * сразу и без перерисовки компонентов. --riv-on-accent — цвет текста на
 * акцентном фоне (text-riv-on-accent), подбирается по яркости акцента,
 * если пользователь не выбрал его явно.
 * --riv-accent-text — «читаемый» акцент (text-riv-accent-text) для текста,
 * иконок и тонких рамок: на тёмных акцентах (чёрный) осветляется.
 */
export function applyAccent(id: string | undefined, buttonTone?: AccentButtonTone) {
  const accent = getAccent(id);
  const root = document.documentElement;
  root.style.setProperty('--riv-accent', accent.rgb);
  root.style.setProperty('--riv-accent-hover', accent.hoverRgb);
  root.style.setProperty('--riv-on-accent', accentContrast(accent.rgb, buttonTone));
  root.style.setProperty('--riv-accent-text', accentReadableRgb(accent.rgb));
}
