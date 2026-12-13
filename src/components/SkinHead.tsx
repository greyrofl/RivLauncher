import { useEffect, useState } from 'react';
import { api } from '../api';
import defaultSkin from '../assets/default-skin.png';

/**
 * Голова скина игрока: плоский кроп текстуры (лицо 8×8 + слой шляпы поверх).
 * Пока текстура не загружена или её нет на сервере — показывается дефолтный скин.
 */

// URL скина кэшируем по uuid: голова рисуется в нескольких местах (плита аккаунта,
// окно профиля), а запрос текстур нужен один.
const skinCache = new Map<string, Promise<string | null>>();
const listeners = new Set<() => void>();

/** Сбросить кэш скина — после смены скина, чтобы головы обновились. */
export function invalidateSkinCache(uuid?: string) {
  if (uuid) skinCache.delete(uuid);
  else skinCache.clear();
  listeners.forEach((l) => l());
}

function loadSkinUrl(uuid: string): Promise<string | null> {
  let pending = skinCache.get(uuid);
  if (!pending) {
    pending = api
      .fetchPlayerTextures(uuid)
      .then((textures) => textures.skinUrl ?? null)
      .catch(() => null);
    skinCache.set(uuid, pending);
  }
  return pending;
}

interface Props {
  /** UUID аккаунта. Без него (или пока грузится) — дефолтный скин. */
  uuid?: string | null;
  /** Сторона квадрата головы в px. */
  size?: number;
  className?: string;
}

export default function SkinHead({ uuid, size = 28, className = '' }: Props) {
  const [skinUrl, setSkinUrl] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  // Подписка на сброс кэша (смена скина) — заставляет перечитать текстуру
  useEffect(() => {
    const listener = () => setVersion((v) => v + 1);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  useEffect(() => {
    if (!uuid) {
      setSkinUrl(null);
      return;
    }
    let cancelled = false;
    void loadSkinUrl(uuid).then((url) => {
      if (!cancelled) setSkinUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [uuid, version]);

  const url = skinUrl || defaultSkin;
  // Кожа 64×64 (и legacy 64×32): лицо занимает 8×8 с координаты (8,8),
  // слой шляпы — с (40,8). Увеличиваем картинку в 8 раз и обрезаем нужное окно.
  const scaled = size * 8;
  // maxWidth: none обязателен — preflight Tailwind ставит img { max-width: 100% },
  // из-за чего увеличенная картинка сжималась до контейнера и голова пропадала
  // (в плите аккаунта был просто пустой серый круг).
  const layer = (left: number) => ({
    left,
    top: -size,
    width: scaled,
    height: scaled,
    maxWidth: 'none',
  });

  return (
    <div
      className={`relative overflow-hidden flex-shrink-0 ${className}`}
      style={{ width: size, height: size, borderRadius: '50%', imageRendering: 'pixelated' }}
    >
      <img
        src={url}
        alt=""
        draggable={false}
        className="absolute select-none"
        style={layer(-size)}
      />
      <img
        src={url}
        alt=""
        draggable={false}
        className="absolute select-none"
        style={layer(-size * 5)}
      />
    </div>
  );
}
