/**
 * Форматирование времени игры (минуты → человекочитаемая строка).
 * Общий для профиля («наиграно»), плиток сборок и меню всех сборок.
 */

/** «12 ч 30 мин» / «45 мин» / «—» для неизвестного значения. */
export function formatPlaytime(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined) return '—';
  const hours = Math.floor(minutes / 60);
  const rest = Math.round(minutes % 60);
  if (hours === 0) return `${rest} мин`;
  return `${hours} ч ${rest} мин`;
}

/** Компактный вариант для плиток: «12 ч» / «45 мин». */
export function formatPlaytimeShort(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || minutes <= 0) return '—';
  const hours = Math.floor(minutes / 60);
  if (hours === 0) return `${Math.round(minutes)} мин`;
  return `${hours} ч`;
}
