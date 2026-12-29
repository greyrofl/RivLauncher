import { expect, test } from 'bun:test';
import {
  combinedPlaytimeMinutes,
  formatPlaytime,
  totalPlaytimeMinutes,
} from '../src/format';

test('sums local minutes across all packs', () => {
  expect(totalPlaytimeMinutes({ riv_underforge: 125, riv_vanilla: 118, riv_magic: 0 })).toBe(243);
  expect(totalPlaytimeMinutes(undefined)).toBe(0);
  expect(totalPlaytimeMinutes({ a: 0, b: -5 })).toBe(0);
});

test('takes hours from the server and only the local minute remainder', () => {
  // Сервер: 2 часа; локально 243 мин = 4 ч 03 мин → берём только 03 мин.
  const total = combinedPlaytimeMinutes(120, { riv_underforge: 125, riv_vanilla: 118 });
  expect(total).toBe(123);
  expect(formatPlaytime(total)).toBe('2 ч 3 мин');

  // Локальные 60 минут не превращаются в ещё один час.
  expect(formatPlaytime(combinedPlaytimeMinutes(180, { a: 60 }))).toBe('3 ч 0 мин');
  expect(formatPlaytime(combinedPlaytimeMinutes(600, { a: 90 }))).toBe('10 ч 30 мин');
});

test('shows local minutes when server time is unavailable', () => {
  expect(formatPlaytime(combinedPlaytimeMinutes(null, { a: 125 }))).toBe('5 мин');
  expect(combinedPlaytimeMinutes(null, undefined)).toBeNull();
  expect(formatPlaytime(null)).toBe('—');
});

test('formats minutes and carries rounding correctly', () => {
  expect(formatPlaytime(45)).toBe('45 мин');
  expect(formatPlaytime(0)).toBe('0 мин');
  expect(formatPlaytime(179.6)).toBe('3 ч 0 мин');
});
