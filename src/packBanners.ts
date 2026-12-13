import type { PackAssets } from './types';

function bannerUrls(value: string | string[] | undefined): string[] {
  const urls = new Set<string>();
  for (const entry of Array.isArray(value) ? value : [value]) {
    const url = typeof entry === 'string' ? entry.trim() : '';
    if (url) urls.add(url);
  }
  return [...urls];
}

export function getPackBanners(assets: PackAssets): string[] {
  const urls = bannerUrls(assets.background_banners);
  return urls.length > 0 ? urls : bannerUrls(assets.background_banner);
}

export function pickPackBanner(assets: PackAssets): string | undefined {
  const urls = getPackBanners(assets);
  return urls.length < 2 ? urls[0] : urls[Math.floor(Math.random() * urls.length)];
}
