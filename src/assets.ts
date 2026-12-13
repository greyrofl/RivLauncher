import { getPackBanners } from './packBanners';
import type { LauncherConfig } from './types';

/**
 * Ключ кэша должен совпадать со строкой из конфига: URL.href нормализует
 * адрес и ломает соответствие, поэтому проверяем, но отдаём исходную строку.
 */
export function assetUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const url = value.trim();
  if (!/^https?:\/\//i.test(url)) return undefined;
  try {
    new URL(url);
    return url;
  } catch {
    return undefined;
  }
}

/** Все изображения конфига, которые можно показать в интерфейсе. */
export function collectAssetUrls(config: LauncherConfig | null | undefined): string[] {
  if (!config) return [];
  const urls = new Set<string>();
  const add = (value: unknown) => {
    const url = assetUrl(value);
    if (url) urls.add(url);
  };

  for (const pack of config.server_packs) {
    add(pack.assets.sidebar_icon);
    add(pack.assets.main_logo);
    add(pack.assets.wide_logo);
    for (const banner of getPackBanners(pack.assets)) add(banner);
    for (const addon of pack.addons || []) add(addon.banner);
  }
  return [...urls];
}
