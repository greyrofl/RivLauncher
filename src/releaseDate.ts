/**
 * Сборка может быть ещё не выпущена: вместо ссылки на архив в `download_url`
 * указывают дату релиза — `2026.12.27`, `2026:12:27` или `2026-12-27`.
 * Тогда кнопка скачивания превращается в дату без года.
 */
export interface PackRelease {
  date: Date;
  /** «27 декабря» — без года. */
  label: string;
}

const DATE_RE = /^(\d{4})[.:-](\d{2})[.:-](\d{2})$/;

export function parseReleaseDate(value: string | null | undefined): Date | null {
  if (typeof value !== 'string') return null;
  const match = DATE_RE.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  const valid =
    date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
  return valid ? date : null;
}

export function formatReleaseDate(date: Date): string {
  return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
}

export function getPackRelease(downloadUrl: string | null | undefined): PackRelease | null {
  const date = parseReleaseDate(downloadUrl);
  return date ? { date, label: formatReleaseDate(date) } : null;
}
