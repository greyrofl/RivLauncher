import { useEffect, useMemo, useRef, useState } from 'react';
import { convertFileSrc } from '@tauri-apps/api/core';
import { useLauncherStore } from '../store';
import { api } from '../api';
import { getPackBanners } from '../packBanners';
import { useAssetUrl } from '../useAssetUrl';
import type { LauncherConfig, ServerPack } from '../types';
import AssetImage from './ui/AssetImage';

/** URL видеофона сборки: сначала своё видео сборки, затем общий для лаунчера. */
function packVideoUrl(pack: ServerPack, config: LauncherConfig | null): string | null {
  return pack.assets.background_video || config?.launcher_video || config?.site_video || null;
}

/**
 * Возвращает URL видеофона сборки: сначала своё видео сборки,
 * затем общий для лаунчера. Если ничего нет — null (показываем только картинку).
 */
export function usePackVideoUrl(pack: ServerPack | null): string | null {
  const config = useLauncherStore((s) => s.config);
  if (!pack) return null;
  return packVideoUrl(pack, config);
}

interface Props {
  pack: ServerPack;
}

/** Один слой видео: пауза и прозрачность, пока он не активен. */
function VideoLayer({
  src,
  poster,
  active,
  paused,
  onError,
}: {
  src: string;
  poster?: string;
  active: boolean;
  paused: boolean;
  onError: () => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const posterSrc = useAssetUrl(poster);

  // Неактивные слои стоят на паузе: буфер сохраняется, впустую не декодируется
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    if (!active || paused) video.pause();
    else video.play().catch(() => {});
  }, [active, paused, src]);

  // До первого кадра элемент прозрачен, а poster показывает тот же баннер —
  // слой можно включать сразу, чёрного мелькания не будет
  return (
    <video
      ref={ref}
      src={src}
      poster={posterSrc}
      loop
      muted
      playsInline
      preload="auto"
      onError={onError}
      className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-700 ${
        active ? 'opacity-100' : 'opacity-0'
      }`}
    />
  );
}

export default function PackBackground({ pack }: Props) {
  const bgMode = useLauncherStore((s) => s.bgMode);
  const setBgMode = useLauncherStore((s) => s.setBgMode);
  const showPacksMenu = useLauncherStore((s) => s.showPacksMenu);
  const packs = useLauncherStore((s) => s.packs);
  const config = useLauncherStore((s) => s.config);
  const selectedBanner = useLauncherStore((s) => s.selectedPackBanner);

  const banner = selectedBanner ?? getPackBanners(pack.assets)[0];
  const activeUrl = packVideoUrl(pack, config);
  const wantVideo = bgMode === 'video' && !!activeUrl;
  /*
   * Все уникальные видео сборок держим смонтированными с самого старта:
   * переход между вкладками тогда не ждёт загрузки и декодирования —
   * нужное видео уже в буфере, меняется только видимость слоя.
   */
  const layers = useMemo(() => {
    const map = new Map<string, string | undefined>(); // url → баннер сборки-владельца (poster)
    for (const p of packs) {
      const url = packVideoUrl(p, config);
      if (url && !map.has(url)) map.set(url, getPackBanners(p.assets)[0]);
    }
    return Array.from(map, ([url, poster]) => ({ url, poster }));
  }, [packs, config]);

  /*
   * Локальные пути из дискового кэша (%APPDATA%\.riv_launcher\video_cache):
   * Rust качает файл один раз, дальше перезапуск лаунчера читает диск,
   * а не сеть. Промах/ошибка кэша → прямой URL как раньше.
   */
  const [sources, setSources] = useState<Record<string, string>>({});
  const resolved = useRef<Set<string>>(new Set());
  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    for (const { url } of layers) {
      if (resolved.current.has(url)) continue;
      resolved.current.add(url);
      api.getCachedVideo(url)
        .then((path) => { if (!cancelled) setSources((s) => ({ ...s, [url]: convertFileSrc(path) })); })
        .catch(() => { if (!cancelled) setSources((s) => ({ ...s, [url]: url })); });
    }
    // Фоновая проверка свежести могла перекачать файл — подхватываем новую
    // версию. ?v= сбрасывает кэш вебвью: путь тот же, src иначе не изменился бы.
    void api.onVideoCacheUpdated((p) => {
      if (!cancelled && resolved.current.has(p.url)) {
        setSources((s) => ({ ...s, [p.url]: convertFileSrc(p.path) + '?v=' + Date.now() }));
      }
    }).then((fn) => {
      if (cancelled) fn();
      else unlisten = fn;
    });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [layers]);

  // Активный слой уже смонтирован (путь из кэша получен) — гасим баннер:
  // poster видео показывает тот же баннер, разрыва не видно
  const activeSrc = activeUrl ? sources[activeUrl] : undefined;
  const videoVisible = wantVideo && !!activeSrc;

  return (
    <div className="absolute inset-0 overflow-hidden">
      {/*
       * Появление баннера — только через opacity. Прежний animate-zoom-in
       * масштабировал картинку трансформом, а это на всё время анимации
       * растеризует её в GPU-слой и заметно мылит крупные баннеры.
       */}
      {banner && (
        <div key={`${pack.id}:${banner}`} className="absolute inset-0 animate-fade-bg">
          <AssetImage
            src={banner}
            alt=""
            className={`banner-img w-full h-full object-cover transition-opacity duration-700 ${
              videoVisible ? 'opacity-0' : 'opacity-100'
            }`}
            draggable={false}
          />
        </div>
      )}

      {layers.map(({ url, poster }) => {
        const src = sources[url];
        if (!src) return null;
        return (
          <VideoLayer
            key={url}
            src={src}
            poster={url === activeUrl ? banner : poster}
            active={wantVideo && url === activeUrl}
            paused={showPacksMenu}
            // Битый файл в кэше — пробуем прямой URL; битая ссылка активного
            // видео — откатываемся на баннер
            onError={() => {
              if (src !== url) {
                setSources((s) => ({ ...s, [url]: url }));
              } else if (url === activeUrl) {
                setBgMode('banner');
              }
            }}
          />
        );
      })}

      <div className="absolute inset-0 bg-gradient-to-r from-riv-dark/40 via-riv-dark/10 to-riv-dark/30" />
      <div className="absolute inset-0 bg-gradient-to-t from-riv-dark/70 via-riv-dark/5 to-transparent" />
      {/* Затемнение под плитами верхней панели, чтобы текст читался на любом кадре */}
      <div className="absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-riv-dark/70 to-transparent" />
    </div>
  );
}

/** Переключатель баннер / видео. Не рендерится, если у сборки нет видео. */
export function BackgroundModeToggle({ pack }: Props) {
  const bgMode = useLauncherStore((s) => s.bgMode);
  const setBgMode = useLauncherStore((s) => s.setBgMode);
  const videoUrl = usePackVideoUrl(pack);

  if (!videoUrl) return null;

  const options = [
    {
      mode: 'banner' as const,
      title: 'Баннер',
      icon: (
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909M18 9h.008v.008H18V9zm-15 9.75A2.25 2.25 0 005.25 21h13.5a2.25 2.25 0 002.25-2.25V5.25A2.25 2.25 0 0018.75 3H5.25A2.25 2.25 0 003 5.25v13.5z" />
        </svg>
      ),
    },
    {
      mode: 'video' as const,
      title: 'Видео',
      icon: (
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M21 7.5l-2.25 1.313M21 7.5v2.25m0-2.25l-2.25-1.313M3 7.5l2.25 1.313M3 7.5l2.25-1.313M3 7.5v2.25m9 3l2.25-1.313M12 12.75L9.75 11.437M12 12.75V15m0 6.75l2.25-1.313M12 21.75V19.5m0 2.25L9.75 20.437m0-9L7.5 12.75M21 14.25v2.25l-2.25 1.313m-13.5 0L3 16.5v-2.25" />
        </svg>
      ),
    },
  ];

  return (
    <div className="plate rounded-full p-1 flex items-center gap-0.5 animate-pop-in">
      {options.map((opt) => {
        const active = bgMode === opt.mode;
        return (
          <button
            key={opt.mode}
            onClick={() => setBgMode(opt.mode)}
            title={opt.title}
            className={`w-8 h-8 rounded-full flex items-center justify-center transition-all duration-300 cursor-pointer active:scale-90 ${
              active
                ? 'bg-riv-yellow text-riv-on-accent shadow-lg shadow-riv-yellow/20'
                : 'text-riv-text-muted hover:text-riv-text hover:bg-white/10'
            }`}
          >
            {opt.icon}
          </button>
        );
      })}
    </div>
  );
}
