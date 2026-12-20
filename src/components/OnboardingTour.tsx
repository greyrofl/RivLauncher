import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/**
 * Обучающий тур по лаунчеру: пошаговые выноски-подсказки «что и где».
 * Показывается один раз при первом запуске (пока не выставлен tourSeen).
 * Скипабельный — «Пропустить» или Escape. Список шагов динамический:
 * шаги без элемента [data-tour=...] на экране автоматически пропускаются
 * (например, селектор версий виден только при нескольких версиях сборки).
 */

interface TourStep {
  key: string;
  title: string;
  text: string;
}

export const PACKS_TOUR_STEPS: TourStep[] = [
  {
    key: 'hide-pack',
    title: 'Скрытие сборок',
    text: 'Наведите на карточку сборки и нажмите на глаз — так она исчезнет из левого бара. Снова включить её можно здесь же.',
  },
];

const STEPS: TourStep[] = [
  {
    key: 'login',
    title: 'Вход в аккаунт',
    text: 'Здесь ваш профиль: ник, Рив-коины и статистика. Не вошли — кликните и авторизуйтесь.',
  },
  {
    key: 'packs',
    title: 'Меню всех сборок',
    text: 'Полный список сборок с поиском и карточками. Отсюда удобно выбирать и устанавливать новую сборку.',
  },
  {
    key: 'sidebar',
    title: 'Левая панель',
    text: 'Переключайтесь между сборками: у каждой своя иконка, общая для всех её версий. Иконки можно перетаскивать, выстраивая свой порядок.',
  },
  {
    key: 'addons',
    title: 'Аддоны',
    text: 'Дополнительные моды для сборки: установка, включение и отключение в одном окне.',
  },
  {
    key: 'version',
    title: 'Версия сборки',
    text: 'Если у сборки несколько версий — они переключаются здесь, прямо в основной зоне.',
  },
];

interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
}

const PAD = 10;
const GAP = 14;
const TOOLTIP_W = 320;

interface OnboardingTourProps {
  open: boolean;
  onClose: () => void;
  steps?: TourStep[];
}

export default function OnboardingTour({ open, onClose, steps: customSteps }: OnboardingTourProps) {
  const [steps, setSteps] = useState<TourStep[] | null>(null);
  const [index, setIndex] = useState(0);
  const [spot, setSpot] = useState<Rect | null>(null);
  const [tooltip, setTooltip] = useState<Rect | null>(null);

  const tipRef = useRef<HTMLDivElement>(null);
  // Актуальный шаг на момент обработки событий (resize/place)
  const currentStepRef = useRef<TourStep | null>(null);
  // Тур собрался открыться: защита от повторного сбора шагов, если компонент
  // перерисовался (onClose — новая функция на каждый рендер родителя)
  const wasOpenRef = useRef(false);

  const current = steps?.[index] ?? null;
  currentStepRef.current = current;

  // При открытии собираем доступные шаги: элементы должны быть в DOM
  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;
    const available = (customSteps ?? STEPS).filter((s) => document.querySelector(`[data-tour="${s.key}"]`));
    if (available.length === 0) {
      onClose();
      return;
    }
    setSteps(available);
    setIndex(0);
  }, [open, onClose]);

  /** Позиционирует спотлайт вокруг цели и тултип рядом с ней. */
  const place = () => {
    const step = currentStepRef.current;
    if (!step) return;
    const el = document.querySelector<HTMLElement>(`[data-tour="${step.key}"]`);
    if (!el) return;

    const r = el.getBoundingClientRect();
    const s: Rect = {
      left: r.left - PAD,
      top: r.top - PAD,
      width: r.width + PAD * 2,
      height: r.height + PAD * 2,
    };
    setSpot(s);

    const w = Math.min(TOOLTIP_W, window.innerWidth - 16);
    // Тултип горизонтально к левому краю цели на левой половине экрана и наоборот
    let left = Math.max(8, r.left - PAD);
    if (r.left + r.width / 2 >= window.innerWidth / 2) {
      left = Math.min(window.innerWidth - w - 8, r.left + r.width + PAD - w);
    }

    const h = tipRef.current?.offsetHeight || 150;
    let top: number;
    if (r.bottom + GAP + h <= window.innerHeight) {
      top = r.bottom + GAP;
    } else if (r.top - GAP - h >= 0) {
      top = r.top - GAP - h;
    } else {
      top = Math.max(8, window.innerHeight - h - 8);
    }
    setTooltip({ top, left, width: w, height: h });
  };

  // Перемещение при смене шага и ресайзе окна
  useLayoutEffect(() => {
    if (!open || !current) return;
    place();
    const onResize = () => place();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, current?.key]);

  // На следующем кадре у тултипа уже известна реальная высота — поправляем позицию
  useEffect(() => {
    if (!open || !current) return;
    const raf = requestAnimationFrame(place);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, index, current?.key]);

  const next = () => setIndex((i) => Math.min(steps!.length - 1, i + 1));
  const prev = () => setIndex((i) => Math.max(0, i - 1));

  useEffect(() => {
    if (!open || !steps) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') next();
      else if (e.key === 'ArrowLeft') prev();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, steps, index]);

  if (!open || !steps || !current) return null;

  const last = index === steps.length - 1;

  return (
    // Корень не перехватывает клики: основной интерфейс остаётся кликабельным,
    // перехватывает только сама карточка тултипа
    <div className="fixed inset-0 z-[200]" style={{ pointerEvents: 'none' }}>
      {/* Спотлайт: тёмная «дырка» вокруг цели + подсвечивающее кольцо */}
      {spot && (
        <div
          className="absolute"
          style={{
            left: spot.left,
            top: spot.top,
            width: spot.width,
            height: spot.height,
            animation: 'fadeIn 0.25s ease-out',
          }}
        >
          <div
            className="absolute inset-0 rounded-2xl"
            style={{ boxShadow: '0 0 0 100vmax rgba(0, 0, 0, 0.58)' }}
          />
          <div className="absolute inset-0 rounded-2xl border-2 border-riv-yellow/80 animate-pulse-glow" />
        </div>
      )}

      {/* Выноска-тултип */}
      {tooltip && (
        <div
          ref={tipRef}
          className="absolute animate-scale-in pointer-events-auto"
          style={{ left: tooltip.left, top: tooltip.top, width: tooltip.width }}
        >
          <div className="plate rounded-2xl p-5 text-riv-text">
            <div className="flex items-center justify-between gap-3 mb-2">
              <span className="text-[10px] font-bold tracking-widest text-riv-accent-text">
                ШАГ {index + 1} ИЗ {steps.length}
              </span>
              <button
                onClick={onClose}
                className="text-xs text-riv-text-muted hover:text-riv-text transition-colors cursor-pointer"
              >
                Пропустить
              </button>
            </div>

            <h3 className="text-base font-bold mb-1.5">{current.title}</h3>
            <p className="text-sm text-riv-text-muted leading-relaxed">{current.text}</p>

            <div className="flex items-center justify-between mt-4">
              <div className="flex items-center gap-1.5">
                {steps.map((s, i) => (
                  <span
                    key={s.key}
                    className={`h-1.5 rounded-full transition-all duration-200 ${
                      i === index
                        ? 'w-5 bg-riv-yellow'
                        : 'w-1.5 bg-riv-border'
                    }`}
                  />
                ))}
              </div>

              <div className="flex items-center gap-2">
                {index > 0 && (
                  <button
                    onClick={prev}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold text-riv-text-muted
                               hover:text-riv-text hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    Назад
                  </button>
                )}
                <button
                  onClick={last ? onClose : next}
                  className={`px-4 py-1.5 rounded-lg text-xs font-bold tracking-wide transition-all duration-200
                             cursor-pointer active:scale-95 ${
                               last
                                 ? 'bg-riv-yellow text-riv-on-accent'
                                 : 'bg-riv-yellow/15 text-riv-accent-text border border-riv-yellow/30 hover:bg-riv-yellow/25'
                             }`}
                >
                  {last ? 'Готово' : 'Далее'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
