import { expect, test } from 'bun:test';
import { formatReleaseDate, getPackRelease, parseReleaseDate } from '../src/releaseDate';

test('treats a date string as a release date instead of a download link', () => {
  expect(parseReleaseDate('2026.12.27')?.getTime()).toBe(new Date(2026, 11, 27).getTime());
  expect(parseReleaseDate('2026:12:27')?.getTime()).toBe(new Date(2026, 11, 27).getTime());
  expect(parseReleaseDate('2026-12-27')?.getTime()).toBe(new Date(2026, 11, 27).getTime());
  expect(parseReleaseDate(' 2026.12.27 ')?.getTime()).toBe(new Date(2026, 11, 27).getTime());
});

test('does not mistake real links or invalid dates for a release', () => {
  for (const value of [
    'https://example.org/pack.zip',
    '2026.13.01',
    '2026.02.30',
    '26.12.27',
    '2026/12/27',
    '',
    null,
    undefined,
  ]) {
    expect(parseReleaseDate(value)).toBeNull();
  }
});

test('formats the button label without a year', () => {
  const release = getPackRelease('2026.12.27');
  expect(release?.label).toBe('27 декабря');
  expect(release?.label).not.toContain('2026');
  expect(formatReleaseDate(new Date(2027, 0, 5))).toBe('5 января');
});
