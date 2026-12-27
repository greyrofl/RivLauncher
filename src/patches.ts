import type { PackPatch } from './types';

/** Приводит `server_packs[].patches` из конфига к безопасному виду. */
export function normalizePatches(value: unknown): PackPatch[] {
  if (!Array.isArray(value)) return [];
  const patches: PackPatch[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue;
    const entry = raw as Record<string, unknown>;
    const url = typeof entry.url === 'string' ? entry.url.trim() : '';
    if (!/^https?:\/\//i.test(url)) continue;
    const text = (v: unknown) => {
      const s = typeof v === 'string' ? v.trim() : '';
      return s || undefined;
    };
    const patch: PackPatch = { url };
    const id = text(entry.id);
    const version = text(entry.version);
    const sha1 = text(entry.sha1);
    if (id) patch.id = id;
    if (version) patch.version = version;
    if (sha1) patch.sha1 = sha1;
    if (Array.isArray(entry.remove)) {
      const remove = entry.remove
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim())
        .filter(Boolean);
      if (remove.length > 0) patch.remove = remove;
    }
    patches.push(patch);
  }
  return patches;
}
