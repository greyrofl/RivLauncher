import type { ServerPack } from './types';

/** `"2.3 RIVCRAFT: Underforge"` → `"2.3"`. */
export function seasonVersionFromName(name: string | undefined): string | null {
  if (!name) return null;
  const match = /^\s*(\d+(?:\.\d+)*)\s+/.exec(name);
  return match ? match[1] : null;
}

/** Убирает префикс версии сезона из имени для подсказок. */
export function stripSeasonPrefix(name: string | undefined): string {
  if (!name) return '';
  return name.replace(/^\s*\d+(?:\.\d+)*\s+/, '');
}

/** Версия сезона из имени, а если её нет — из поля version. */
export function seasonVersion(pack: ServerPack): string {
  return seasonVersionFromName(pack.name) ?? pack.version;
}

export function compareSeason(a: string, b: string): number {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const na = pa[i] || 0;
    const nb = pb[i] || 0;
    if (na !== nb) return na - nb;
  }
  return 0;
}
