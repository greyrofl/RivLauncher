import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { useLauncherStore } from '../store';
import type { ServerPack } from '../types';
import { api, type ServerStatus } from '../api';
import { compareVersions } from '../store';
import { formatPlaytimeShort } from '../format';
import AssetImage from './ui/AssetImage';
import { getPackRelease } from '../releaseDate';
import { getPackBanners } from '../packBanners';
import ExpandableText from './ui/ExpandableText';
import { CircularProgress } from './ProgressCard';

/** Широкий логотип сборки: широкий вариант, иначе основной. */
function wideLogo(pack: ServerPack) {
  return pack.assets.wide_logo || pack.assets.main_logo;
}

function EyeIcon({ hidden }: { hidden: boolean }) {
  return hidden ? (
    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M3.98 8.223A10.477 10.477 0 001.934 12C3.226 16.338 7.244 19.5 12 19.5c.993 0 1.953-.138 2.863-.395M6.228 6.228A10.45 10.45 0 0112 4.5c4.756 0 8.773 3.162 10.065 7.498a10.523 10.523 0 01-4.293 5.774M6.228 6.228L3 3m3.228 3.228l3.65 3.65m7.894 7.894L21 21m-3.228-3.228l-3.65-3.65m0 0a3 3 0 10-4.243-4.243" />
    </svg>
  ) : (
    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M2.036 12.322a1.012 1.012 0 010-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178z" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
    </svg>
  );
}

interface CardProps {
  pack: ServerPack;
  index: number;
  isSelected: boolean;
  isHidden: boolean;
  canHide: boolean;
  serverStatus?: ServerStatus;
  /** Наиграно в этой сборке (минуты) по подсчётам лаунчера. */
  playtimeMinutes?: number;
  onHover: () => void;
  onSelect: () => void;
  onToggleHidden: () => void;
  forceShowEye?: boolean;
  downloadPercent?: number;
}

/**
 * Плитка статуса сервера: индикатор (градация) рядом со статусом (если есть server_ip).
 */
function ServerStatusTile({ serverIp, status, dimmed }: { serverIp?: string; status?: ServerStatus; dimmed?: boolean }) {
  let dot = 'bg-riv-text-muted/40';
  let text = 'Доступно, без сервера';
  let bright = false;
  if (serverIp) {
    if (status) {
      if (status.online) {
        dot = 'bg-green-400 animate-pulse';
        text = `${status.players} онлайн`;
        bright = true;
      } else {
        dot = 'bg-red-400/70';
        text = 'Офлайн';
      }
    } else {
      dot = 'bg-riv-text-muted/40 animate-pulse';
      text = 'Проверка...';
    }
  }
  return (
    <div
      className={`flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-riv-surface-light/80 border border-riv-border
                  text-[10px] font-semibold tracking-wide text-riv-text-muted
                  transition-opacity duration-200 ${dimmed ? 'opacity-50' : 'opacity-90'}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${dot}`} />
      <span className={bright ? 'text-riv-text tabular-nums' : undefined}>{text}</span>
    </div>
  );
}

function PackCard({
  pack,
  index,
  isSelected,
  isHidden,
  canHide,
  serverStatus,
  playtimeMinutes,
  onHover,
  onSelect,
  onToggleHidden,
  forceShowEye,
  downloadPercent,
}: CardProps) {
  const cannotHide = !isHidden && !canHide;
  const playtime = playtimeMinutes || 0;

  return (
    <div
      onMouseEnter={onHover}
      onClick={onSelect}
      style={{ '--i': index } as CSSProperties}
      className="stagger-item group relative h-36 rounded-2xl cursor-pointer flex-shrink-0 flex flex-col justify-center items-start gap-2 pl-6 pr-16
                 transition-colors duration-200 hover:bg-white/[0.045] active:bg-white/[0.07]"
    >
      {/*
        * Логотип сборки — широкий (wide_logo), фиксируем высоту, чтобы скролл не прыгал:
        * в карточке wordmark-ы (соотношение ~3.4-4.3), для ширины 400 уже вписываются
        * в ограничение maxHeight карточки.
        */}
      <AssetImage
        src={wideLogo(pack)}
        alt={pack.name}
        draggable={false}
        width={400}
        className={`pixel-img transition-all duration-300 ease-out group-hover:scale-[1.04]
                    drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)] flex-shrink-0
                    ${isHidden
                      ? 'grayscale opacity-40 group-hover:grayscale-0 group-hover:opacity-90'
                      : isSelected
                        ? 'opacity-100'
                        : 'opacity-70 group-hover:opacity-100'}`}
        style={{ width: 400, height: 'auto', maxHeight: 104, objectFit: 'contain', objectPosition: 'left' }}
      />

      <div className="flex items-center gap-2">
        {downloadPercent !== undefined && (
          <div className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-riv-accent/15 border border-riv-accent/40 text-riv-text text-[10px] font-bold">
            <CircularProgress percent={downloadPercent} size={14} strokeWidth={3} className="text-riv-accent-text" />
            <span className="tabular-nums">Скачивание {downloadPercent}%</span>
          </div>
        )}
        <ServerStatusTile serverIp={pack.server_ip} status={serverStatus} dimmed={isHidden} />
        {playtime > 0 && (
          <div
            title="Наиграно в этой сборке (по данным лаунчера)"
            className={`flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-riv-surface-light/80 border border-riv-border
                        text-[10px] font-semibold tracking-wide text-riv-text-muted
                        transition-opacity duration-200 ${isHidden ? 'opacity-50' : 'opacity-90'}`}
          >
            <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <span className="tabular-nums">{formatPlaytimeShort(playtime)}</span>
          </div>
        )}
      </div>

      <button
        data-tour="hide-pack"
        onClick={(e) => {
          e.stopPropagation();
          onToggleHidden();
        }}
        disabled={cannotHide}
        title={
          isHidden
            ? 'Показать в левом баре'
            : canHide
              ? 'Скрыть в левом баре'
              : 'Нельзя скрыть последнюю сборку'
        }
        className={`absolute top-2.5 right-2.5 w-8 h-8 rounded-full flex items-center justify-center
                    border transition-all duration-200
                    ${forceShowEye ? 'opacity-100 ring-2 ring-riv-yellow/60' : 'opacity-0 group-hover:opacity-100'}
                    ${cannotHide
                      ? 'bg-black/40 text-white/25 border-white/10 cursor-not-allowed'
                      : isHidden
                        ? 'bg-riv-yellow/20 text-riv-accent-text border-riv-yellow/40 cursor-pointer active:scale-90'
                        : 'bg-black/50 text-riv-text-muted border-white/15 hover:text-riv-text hover:bg-black/70 cursor-pointer active:scale-90'}`}
      >
        <EyeIcon hidden={isHidden} />
      </button>

      {isSelected && (
        <div className="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-14 rounded-r-full bg-riv-yellow" />
      )}
    </div>
  );
}

/**
 * Меню выбора сборки на весь экран.
 * closing=true запускает exit-анимацию снаружи (из App).
 */
export default function PacksMenu({ closing = false }: { closing?: boolean }) {
  const packs = useLauncherStore((s) => s.packs);
  const selectedPackId = useLauncherStore((s) => s.selectedPackId);
  const selectPack = useLauncherStore((s) => s.selectPack);
  const setShowPacksMenu = useLauncherStore((s) => s.setShowPacksMenu);
  const togglePackHidden = useLauncherStore((s) => s.togglePackHidden);
  const hiddenPacks = useLauncherStore((s) => s.settings.hiddenPacks) || [];
  const playtimeByPack = useLauncherStore((s) => s.settings.playtimeByPack) || {};
  const showPacksTour = useLauncherStore((s) => s.showPacksTour);
  const packStates = useLauncherStore((s) => s.packStates);
  const downloadingPackId = useLauncherStore((s) => s.downloadingPackId);

  const [hoveredPackId, setHoveredPackId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const releaseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /*
   * Тяжелая прокрутка (без overscroll на границах): если список уже на границе,
   * а колесо продолжает крутить в ту же сторону, то блокируем событие,
   * а контейнер «тянется» с пружиной. Через 180 мс после остановки — отпускаем.
   */
  const MAX_PULL = 120;
  // >0 — тянем вверх (к началу), <0 — вниз
  const [pull, setPull] = useState({ offset: 0, releasing: false });

  /*
   * Градиентный fade на краях списка: содержимое плавно исчезает сверху/снизу,
   * а не обрезается резкой кромкой.
   */
  const EDGE_FADE = 36;
  const updateEdgeFade = () => {
    const el = scrollRef.current;
    if (!el) return;
    const top = Math.min(EDGE_FADE, el.scrollTop);
    const bottom = Math.min(EDGE_FADE, el.scrollHeight - el.scrollTop - el.clientHeight);
    const mask = `linear-gradient(to bottom, transparent ${top - EDGE_FADE}px, black ${top}px, black calc(100% - ${bottom}px), transparent calc(100% - ${bottom}px + ${EDGE_FADE}px))`;
    el.style.maskImage = mask;
    el.style.webkitMaskImage = mask;
  };

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const atTop = el.scrollTop <= 0;
      const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
      const overTop = e.deltaY < 0 && atTop;
      const overBottom = e.deltaY > 0 && atBottom;
      if (!overTop && !overBottom) return; // событие не за границами списка
      e.preventDefault();
      // Firefox шлёт deltaMode=1 (строки), приводим к пикселям
      const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      const dir = overTop ? 1 : -1;
      setPull((prev) => {
        // сопротивление растёт при приближении к краю
        const resistance = Math.max(0.12, 1 - Math.abs(prev.offset) / MAX_PULL);
        const offset = Math.max(
          -MAX_PULL,
          Math.min(MAX_PULL, prev.offset + dir * Math.abs(delta) * 0.45 * resistance),
        );
        return { offset, releasing: false };
      });
      if (releaseTimer.current) clearTimeout(releaseTimer.current);
      releaseTimer.current = setTimeout(() => setPull({ offset: 0, releasing: true }), 180);
    };
    const onScroll = () => updateEdgeFade();
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('scroll', onScroll, { passive: true });
    updateEdgeFade();
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('scroll', onScroll);
      if (releaseTimer.current) clearTimeout(releaseTimer.current);
    };
  }, []);

  const groupedPacks = useMemo(() => {
    const groups = new Map<string, ServerPack[]>();
    for (const pack of packs) {
      const key = pack.family || pack.id;
      const arr = groups.get(key);
      if (arr) arr.push(pack);
      else groups.set(key, [pack]);
    }
    return Array.from(groups.values()).map((members) =>
      members.reduce((latest, p) =>
        compareVersions(p.version, latest.version) > 0 ? p : latest,
      ),
    );
  }, [packs]);

  const displayPacks = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return groupedPacks;
    return groupedPacks.filter(
      (p) => p.name.toLowerCase().includes(q) || (p.family || '').toLowerCase().includes(q),
    );
  }, [groupedPacks, query]);

  const previewPack = useMemo(() => {
    const id = hoveredPackId || selectedPackId;
    return packs.find((p) => p.id === id) || null;
  }, [packs, hoveredPackId, selectedPackId]);

  const previewRelease = previewPack ? getPackRelease(previewPack.download_url) : null;
  const previewDownloading =
    !!previewPack && downloadingPackId === previewPack.id && packStates[previewPack.id]?.status === 'downloading';

  /*
   * Пинг-статусы серверов для карточек. Проверяем все уникальные server_ip (если они есть),
   * обновление статуса — каждые 30 секунд.
   */
  const [serverStatuses, setServerStatuses] = useState<Record<string, ServerStatus>>({});
  useEffect(() => {
    const ips = Array.from(new Set(displayPacks.map((p) => p.server_ip).filter((ip): ip is string => !!ip)));
    if (ips.length === 0) return;
    let cancelled = false;
    const pingAll = async () => {
      const results = await Promise.all(
        ips.map(async (ip) => {
          try {
            return [ip, await api.pingServer(ip)] as const;
          } catch {
            return [ip, { online: false, players: 0, maxPlayers: 0, version: null }] as const;
          }
        }),
      );
      if (!cancelled) setServerStatuses(Object.fromEntries(results));
    };
    void pingAll();
    const timer = setInterval(pingAll, 30_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [displayPacks]);

  // Пересчитываем границы при изменении списка (например, после поиска)
  useEffect(() => {
    updateEdgeFade();
  }, [displayPacks]);

  const close = () => setShowPacksMenu(false);

  const handleHover = (packId: string) => {
    setHoveredPackId(packId);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Гарантия «последней скрытой» считается по полному списку, а не по результату поиска
  const visibleCount = groupedPacks.length;

  return (
    <div
      className={`absolute inset-0 z-20 overflow-hidden ${
        closing ? 'animate-fade-out pointer-events-none' : 'animate-fade-in-slow'
      }`}
    >
      <div className="absolute inset-0 bg-riv-dark" />

      {/* В превью показываем первый баннер; случайный выбирается при открытии вкладки. */}
      {displayPacks.map((pack) => {
        const banner = getPackBanners(pack.assets)[0];
        if (!banner) return null;
        return (
          <AssetImage
            key={pack.id}
            src={banner}
            alt=""
            draggable={false}
            className={`banner-img absolute inset-0 w-full h-full object-cover
                        transition-opacity duration-500 ease-out
                        ${pack.id === previewPack?.id ? 'opacity-100 z-[1]' : 'opacity-0 z-0'}`}
          />
        );
      })}

      <div className="relative z-[2] h-full flex">
        {/* Столбец слева: список сборок. Поиск сверху, карточки ниже */}
        <div
          className={`w-[560px] flex-shrink-0 flex flex-col pt-20 pb-6 pl-8 pr-3 ${
            closing ? '' : 'animate-slide-left'
          }`}
        >
          <div className="relative mb-4 mr-2">
            <svg className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-riv-text-muted pointer-events-none" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
            </svg>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Поиск сборок..."
              className="w-full pl-10 pr-3 py-2 rounded-full bg-riv-surface-light/80 border border-riv-border
                         text-sm text-riv-text placeholder:text-riv-text-muted/70
                         focus:border-riv-text-muted focus:outline-none transition-colors"
            />
            {query && (
              <button
                onClick={() => setQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full flex items-center justify-center
                           text-riv-text-muted hover:text-riv-text hover:bg-white/10 transition-colors cursor-pointer"
                title="Очистить"
              >
                <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            )}
          </div>

          <div
            ref={scrollRef}
            className="flex-1 overflow-y-auto pr-2 scrollbar-hidden"
            onMouseLeave={() => setHoveredPackId(null)}
            style={{ overscrollBehavior: 'contain' }}
          >
            {/* Список с пружиной на границах и fade на краях */}
            <div
              className="space-y-4"
              style={{
                transform: `translateY(${pull.offset}px)`,
                opacity: 1 - (Math.abs(pull.offset) / MAX_PULL) * 0.45,
                transition: pull.releasing
                  ? 'transform 0.65s cubic-bezier(0.22, 1.35, 0.36, 1), opacity 0.45s ease-out'
                  : 'none',
              }}
            >
            {displayPacks.length === 0 ? (
              <div className="text-center text-sm text-riv-text-muted py-16">
                Ничего не найдено
              </div>
            ) : (
              displayPacks.map((pack, index) => (
                <PackCard
                  key={pack.id}
                  pack={pack}
                  index={index}
                  isSelected={pack.id === selectedPackId}
                  isHidden={hiddenPacks.includes(pack.id)}
                  canHide={visibleCount > 1}
                  serverStatus={pack.server_ip ? serverStatuses[pack.server_ip] : undefined}
                  playtimeMinutes={playtimeByPack[pack.id]}
                  onHover={() => handleHover(pack.id)}
                  onSelect={() => {
                    selectPack(pack.id);
                    setHoveredPackId(pack.id);
                  }}
                  onToggleHidden={() => togglePackHidden(pack.id)}
                  forceShowEye={showPacksTour}
                  downloadPercent={downloadingPackId === pack.id ? packStates[pack.id]?.progress?.percent : undefined}
                />
              ))
            )}
            </div>
          </div>
        </div>

        {/* Правый столбец: превью выбранной/наведенной сборки */}
        <div
          className={`flex-1 min-w-0 flex flex-col justify-center items-end pr-6 pl-6 py-20 ${
            closing ? '' : 'animate-slide-right'
          }`}
        >
          {previewPack && (
            <div
              key={previewPack.id}
              onClick={(e) => {
                e.stopPropagation();
                selectPack(previewPack.id);
                close();
              }}
              className="group w-full max-w-lg animate-content-in plate rounded-3xl p-8 cursor-pointer
                         transition-transform duration-300 hover:-translate-y-1"
              style={{ transitionTimingFunction: 'var(--ease-out-expo)' }}
            >
              {/* Превью с большим логотипом, обрезка по высоте (высота фиксирована) */}
              <div className="h-36 mb-5 flex items-center justify-start">
                <AssetImage
                  src={previewPack.assets.main_logo}
                  alt={previewPack.name}
                  draggable={false}
                  className="pixel-img w-[480px] h-auto max-h-full object-contain object-left"
                />
              </div>

              <div className="flex items-center gap-3 mb-4">
                <span className="px-3 py-1 rounded-full bg-riv-yellow/15 text-white text-xs font-semibold border border-riv-yellow/30">
                  v{previewPack.version}
                </span>
                <span className="px-3 py-1 rounded-full bg-riv-surface-light/80 text-riv-text-muted text-xs font-semibold border border-riv-border">
                  {previewPack.modloader} {previewPack.mc_version}
                </span>
              </div>

              {previewPack.description && (
                // Клик по «Развернуть» не должен выбирать сборку и закрывать меню
                <div className="mb-6" onClick={(e) => e.stopPropagation()}>
                  <ExpandableText
                    text={previewPack.description}
                    lines={4}
                    className="text-riv-text-muted text-sm leading-relaxed break-words"
                  />
                </div>
              )}

              <div className="flex justify-end">
                {previewDownloading ? (
                  <div className="px-10 py-3.5 rounded-full bg-riv-surface-light border border-riv-border text-riv-text-muted text-sm font-bold tracking-wider cursor-default">
                    Скачивание...
                  </div>
                ) : previewRelease ? (
                  <div
                    title="Сборка ещё не вышла"
                    className="px-10 py-3.5 rounded-full bg-riv-surface-light border border-riv-border
                               text-riv-text-muted text-sm font-bold tracking-wider cursor-default"
                  >
                    {previewRelease.label}
                  </div>
                ) : (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      selectPack(previewPack.id);
                      close();
                    }}
                    className="btn-shine px-10 py-3.5 rounded-full bg-riv-yellow text-riv-on-accent text-sm font-bold tracking-wider
                               hover:bg-yellow-400 transition-all duration-200 cursor-pointer active:scale-95"
                  >
                    ИГРАТЬ
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
