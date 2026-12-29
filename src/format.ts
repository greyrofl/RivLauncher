/**
 * Форматирование времени игры (минуты → человекочитаемая строка).
 * Общий для профиля («наиграно»), плиток сборок и меню всех сборок.
 */

/** «12 ч 30 мин» / «45 мин» / «—» для неизвестного значения. */
export function formatPlaytime(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined) return '—';
  const rounded = Math.max(0, Math.round(minutes));
  const hours = Math.floor(rounded / 60);
  const rest = rounded % 60;
  if (hours === 0) return `${rest} мин`;
  return `${hours} ч ${rest} мин`;
}

/**
 * Суммарное локальное время игры по всем сборкам в минутах.
 */
export function totalPlaytimeMinutes(
  playtimeByPack: Record<string, number> | null | undefined,
): number {
  if (!playtimeByPack) return 0;
  let total = 0;
  for (const minutes of Object.values(playtimeByPack)) {
    if (typeof minutes === 'number' && Number.isFinite(minutes) && minutes > 0) {
      total += Math.round(minutes);
    }
  }
  return total;
}

/**
 * Итог для карточки профиля: целые часы берём с сервера, а минуты — только
 * остаток от суммы локального времени по сборкам. Часы, «образовавшиеся»
 * из локальных минут, не добавляем к серверным часам.
 */
export function combinedPlaytimeMinutes(
  serverPlaytimeMinutes: number | null | undefined,
  playtimeByPack: Record<string, number> | null | undefined,
): number | null {
  const hasServer =
    typeof serverPlaytimeMinutes === 'number' && Number.isFinite(serverPlaytimeMinutes);
  const serverHours = hasServer ? Math.floor(Math.max(0, serverPlaytimeMinutes) / 60) : 0;
  const localMinutes = totalPlaytimeMinutes(playtimeByPack) % 60;
  if (!hasServer && localMinutes === 0) return null;
  return serverHours * 60 + localMinutes;
}

/** Компактный вариант для плиток: «12 ч» / «45 мин». */
export function formatPlaytimeShort(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || minutes <= 0) return '—';
  const hours = Math.floor(minutes / 60);
  if (hours === 0) return `${Math.round(minutes)} мин`;
  return `${hours} ч`;
}
