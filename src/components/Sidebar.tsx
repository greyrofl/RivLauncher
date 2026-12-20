import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { useLauncherStore } from '../store';

import appIcon from '../../assets/rivcraft_app_icon_256.png';
import AssetImage from './ui/AssetImage';
import { stripSeasonPrefix } from '../packSeason';

/** Четыре квадрата: смещения при hover, чтобы они «расходились». */
const SQUARES = [
  { pos: 'top-0 left-0', shift: 'group-hover:-translate-x-[3px] group-hover:-translate-y-[3px]' },
  { pos: 'top-0 right-0', shift: 'group-hover:translate-x-[3px] group-hover:-translate-y-[3px]' },
  { pos: 'bottom-0 left-0', shift: 'group-hover:-translate-x-[3px] group-hover:translate-y-[3px]' },
  { pos: 'bottom-0 right-0', shift: 'group-hover:translate-x-[3px] group-hover:translate-y-[3px]' },
];

/**
 * Перетаскивание иконок в стиле домашнего экрана телефона:
 * захваченная иконка едет за курсором, остальные в реальном времени
 * плавно смещаются, освобождая место (transition на transform).
 * Порог в 5px отличает клик от перетаскивания.
 */
interface DragState {
  key: string;
  fromIndex: number;
  /** Текущая позиция вставки (по вертикали курсора). */
  toIndex: number;
  /** Смещение захваченной иконки от исходного места, px. */
  dy: number;
  /** true после отпускания: иконка мягко доезжает до слота, потом коммит порядка. */
  settling: boolean;
  /** Верхние координаты иконок на момент старта (viewport, без смещений). */
  tops: number[];
}

const DRAG_THRESHOLD = 5;
const SETTLE_MS = 180;

export default function Sidebar() {
  const getSidebarItems = useLauncherStore((s) => s.getSidebarItems);
  const selectFamily = useLauncherStore((s) => s.selectFamily);
  const showPacksMenu = useLauncherStore((s) => s.showPacksMenu);
  const setShowPacksMenu = useLauncherStore((s) => s.setShowPacksMenu);
  const setSidebarOrder = useLauncherStore((s) => s.setSidebarOrder);

  // getSidebarItems создаёт новый массив на каждый вызов — мемоизируем через
  // подписку на зависимые данные (packs, selectedPackId, hiddenPacks, sidebarOrder).
  const packs = useLauncherStore((s) => s.packs);
  const selectedPackId = useLauncherStore((s) => s.selectedPackId);
  const hiddenPacks = useLauncherStore((s) => s.settings.hiddenPacks);
  const sidebarOrder = useLauncherStore((s) => s.settings.sidebarOrder);
  const hideSidebarDivider = useLauncherStore((s) => s.settings.hideSidebarDivider);
  const items = useMemo(
    () => getSidebarItems(),
    [getSidebarItems, packs, selectedPackId, hiddenPacks, sidebarOrder],
  );

  const iconRefs = useRef(new Map<string, HTMLButtonElement | null>());
  // Зажатие кнопки до превышения порога движения
  const pressRef = useRef<{ key: string; startY: number; index: number } | null>(null);
  // Драг был: следующий click (после pointerup) надо съесть
  const suppressClickRef = useRef(false);
  // На кадре коммита перестановки запрещаем transition-transform у обёрток:
  // позиции уже совпадают визуально, анимировать нечего, «двойное смещение» не возникнет.
  const commitLock = useRef(false);

  /*
   * Актуальное состояние драга держим ещё и в ref: pointermove приходит чаще,
   * чем React успевает перерисоваться, поэтому обработчик отпускания читал бы
   * устаревший toIndex (равный исходному) и иконка «отскакивала» бы обратно.
   * Обработчики событий вешаем один раз и берут всё из ref — так им не страшен
   * ни порядок рендера, ни пересоздание замыканий.
   */
  const dragRef = useRef<DragState | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const applyDrag = (next: DragState | null) => {
    dragRef.current = next;
    setDrag(next);
  };

  const itemsRef = useRef(items);
  itemsRef.current = items;

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const press = pressRef.current;
      const d = dragRef.current;
      if (!press || d?.settling) return;

      if (!d) {
        // Клик не превращаем в драг, пока палец/мышь не сдвинулся заметно
        if (Math.abs(e.clientY - press.startY) <= DRAG_THRESHOLD) return;
        commitLock.current = false;
        const tops = itemsRef.current.map((it) => {
          const el = iconRefs.current.get(it.familyKey);
          return el ? el.getBoundingClientRect().top : 0;
        });
        applyDrag({
          key: press.key,
          fromIndex: press.index,
          toIndex: press.index,
          dy: e.clientY - press.startY,
          settling: false,
          tops,
        });
        suppressClickRef.current = true;
        return;
      }

      // Позиция вставки: сколько чужих иконок выше курсора (по их серединам)
      const dy = e.clientY - press.startY;
      let toIndex = 0;
      for (let i = 0; i < d.tops.length; i++) {
        if (i === d.fromIndex) continue;
        if (e.clientY > d.tops[i] + 24) toIndex++;
      }
      if (d.dy !== dy || d.toIndex !== toIndex) applyDrag({ ...d, dy, toIndex });
    };

    const onUp = () => {
      const d = dragRef.current;
      pressRef.current = null;
      if (!d || d.settling) return;
      if (d.fromIndex === d.toIndex) {
        applyDrag(null);
        return;
      }
      // Доводка: захваченная иконка мягко доезжает до целевого слота,
      // затем порядок коммитится (остальные уже стоят на местах)
      applyDrag({ ...d, settling: true, dy: d.tops[d.toIndex] - d.tops[d.fromIndex] });
      const keys = itemsRef.current.map((i) => i.familyKey);
      keys.splice(d.toIndex, 0, keys.splice(d.fromIndex, 1)[0]);
      window.setTimeout(() => {
        commitLock.current = true;
        setSidebarOrder(keys);
        applyDrag(null);
      }, SETTLE_MS);
    };

    const onCancel = () => {
      pressRef.current = null;
      applyDrag(null);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };
  }, [setSidebarOrder]);

  /** Смещение чужой иконки: она занимает слот соседа (в пикселях, с учётом разделителей). */
  const shiftFor = (index: number): number => {
    if (!drag || index === drag.fromIndex) return 0;
    const { fromIndex, toIndex, tops } = drag;
    if (fromIndex < toIndex && index > fromIndex && index <= toIndex) return tops[index - 1] - tops[index];
    if (fromIndex > toIndex && index >= toIndex && index < fromIndex) return tops[index + 1] - tops[index];
    return 0;
  };

  return (
    <div className="w-20 bg-riv-surface flex flex-col items-center py-4 gap-4 border-r border-riv-border flex-shrink-0">
      <img
        src={appIcon}
        alt="Riv"
        className="pixel-img w-12 h-12 object-contain flex-shrink-0"
        draggable={false}
      />

      <div className="w-8 h-px bg-riv-border" />

      <div className="flex-1 w-full min-h-0 overflow-y-auto scrollbar-hidden">
        <div data-tour="sidebar" className="min-h-full flex flex-col items-center justify-center gap-3 px-2 py-1 stagger-up">
          {items.map((item, index) => {
            const prevGroup = index > 0 ? items[index - 1].serverGroup : null;
            const isDragged = drag?.key === item.familyKey;
            // Разделитель всегда в разметке, меняется только прозрачность:
            // иначе при драге высота колонки (justify-center) скачет рывком.
            const showDivider =
              !hideSidebarDivider && prevGroup !== null && prevGroup !== item.serverGroup;
            const shift = shiftFor(index);
            return (
              <div
                key={item.familyKey}
                className="relative flex flex-col items-center"
                style={{
                  transform: isDragged ? undefined : shift !== 0 ? `translateY(${shift}px)` : undefined,
                  transition:
                    isDragged || commitLock.current ? undefined : `transform ${SETTLE_MS}ms ease-out`,
                } as CSSProperties}
              >
                {/*
                  Разделитель рисуем абсолютно, в середине отступа между иконками.
                  В обычном потоке он занимал бы 1px + gap и сдвигал иконки своей
                  группы вниз: во время драга «чужие» слоты (tops) считаются по
                  старой раскладке, и на коммите порядка иконки прыгали бы на
                  высоту разделителя.
                */}
                {showDivider && (
                  <div
                    className={`absolute -top-[6px] left-1/2 -translate-x-1/2 w-8 h-px bg-white/10 transition-opacity duration-300 ${
                      isDragged ? 'opacity-0' : 'opacity-100'
                    }`}
                  />
                )}
                <button
                  ref={(el) => {
                    iconRefs.current.set(item.familyKey, el);
                  }}
                  onClick={() => {
                    if (suppressClickRef.current) {
                      suppressClickRef.current = false;
                      return;
                    }
                    selectFamily(item.familyKey);
                  }}
                  onPointerDown={(e) => {
                    if (e.button !== 0) return;
                    suppressClickRef.current = false;
                    commitLock.current = false;
                    pressRef.current = {
                      key: item.familyKey,
                      startY: e.clientY,
                      index,
                    };
                  }}
                  style={{
                    transform: isDragged
                      ? `translateY(${drag!.dy}px) scale(1.1)`
                      : undefined,
                    // На кадре коммита иконка уже стоит в новом слоте, а inline-transform
                    // снимается: без запрета transition класс «transition-all duration-300»
                    // анимировал бы это снятие и иконка «прилетала» бы из старой позиции.
                    transition: isDragged
                      ? drag!.settling
                        ? `transform ${SETTLE_MS}ms ease-out`
                        : 'none'
                      : commitLock.current
                        ? 'none'
                        : undefined,
                    zIndex: isDragged ? 20 : undefined,
                    opacity: isDragged ? 1 : undefined,
                  } as CSSProperties}
                  className={`
                    relative w-12 h-12 rounded-xl overflow-hidden flex-shrink-0
                    border touch-none select-none
                    ${isDragged
                      ? 'cursor-grabbing border-riv-yellow shadow-lg shadow-black/50'
                      : 'cursor-grab active:cursor-grabbing transition-all duration-300'
                    }
                    ${item.isSelected && !isDragged
                      ? 'border-riv-accent opacity-100 scale-105 shadow-[0_0_16px_rgb(var(--riv-accent)/0.35)]'
                      : !isDragged
                        ? 'border-transparent opacity-40 hover:opacity-80 hover:scale-105 hover:border-riv-border'
                        : ''
                    }
                  `}
                  title={stripSeasonPrefix(item.pack.name)}
                >
                  <AssetImage
                    src={item.pack.assets.sidebar_icon}
                    alt={stripSeasonPrefix(item.pack.name)}
                    className="w-full h-full object-cover"
                    draggable={false}
                  />
                </button>
              </div>
            );
          })}
        </div>
      </div>

      <button
        onClick={() => setShowPacksMenu(!showPacksMenu)}
        data-tour="packs"
        className={`group relative w-12 h-12 rounded-xl flex items-center justify-center no-drag cursor-pointer
                    border transition-all duration-300 active:scale-95 ${
                      showPacksMenu
                        ? 'bg-riv-yellow/15 text-riv-accent-text border-riv-yellow/40 shadow-lg shadow-riv-yellow/10'
                        : 'bg-riv-surface-light text-riv-text-muted hover:text-riv-text border-riv-border hover:border-riv-text-muted'
                    }`}
        title="Все сборки"
      >
        <div
          className={`relative w-[18px] h-[18px] transition-transform duration-500 ${
            showPacksMenu ? 'rotate-45 scale-90' : 'rotate-0'
          }`}
          style={{ transitionTimingFunction: 'var(--ease-out-back)' }}
        >
          {SQUARES.map((sq, i) => (
            <span
              key={sq.pos}
              style={{ transitionDelay: `${i * 40}ms` }}
              className={`absolute ${sq.pos} ${sq.shift} w-2 h-2 rounded-[3px] bg-current
                          transition-transform duration-300 ease-out`}
            />
          ))}
        </div>
      </button>
    </div>
  );
}
