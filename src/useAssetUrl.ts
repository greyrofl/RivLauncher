import { useLauncherStore } from './store';

/** Локальный asset://src из кэша, если ассет уже скачан; иначе исходный URL. */
export function useAssetUrl(url?: string | null): string | undefined {
  const source = useLauncherStore((s) => (url ? s.assetSources[url] : undefined));
  return source || url || undefined;
}
