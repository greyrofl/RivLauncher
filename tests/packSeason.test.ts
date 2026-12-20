import { expect, test } from 'bun:test';
import {
  compareSeason,
  seasonVersion,
  seasonVersionFromName,
  stripSeasonPrefix,
} from '../src/packSeason';
import type { ServerPack } from '../src/types';

const pack = (id: string, name: string, version: string): ServerPack => ({
  id, name, version, mc_version: '1.20.1', modloader: 'Forge',
  download_url: 'https://example.org/pack.zip',
  assets: { sidebar_icon: '/icon.png', main_logo: '/logo.png' },
});

test('parses a season version prefix from the config name', () => {
  expect(seasonVersionFromName('2.3 RIVCRAFT: Underforge')).toBe('2.3');
  expect(seasonVersionFromName('1.9 RIVCRAFT: Magic')).toBe('1.9');
  expect(seasonVersionFromName('RIV 2.3: UNDERFORGE')).toBeNull();
  expect(seasonVersionFromName(undefined)).toBeNull();
});

test('strips the prefix for tooltips and falls back to the pack version', () => {
  expect(stripSeasonPrefix('2.3 RIVCRAFT: Underforge')).toBe('RIVCRAFT: Underforge');
  expect(stripSeasonPrefix('RIV 2.3: UNDERFORGE')).toBe('RIV 2.3: UNDERFORGE');
  expect(seasonVersion(pack('riv_a', '2.3 RIVCRAFT: Underforge', '2.3.0'))).toBe('2.3');
  expect(seasonVersion(pack('riv_b', 'RIV: Magic', '1.9.0'))).toBe('1.9.0');
});

test('compares season versions numerically', () => {
  expect(compareSeason('2.3', '1.9')).toBeGreaterThan(0);
  expect(compareSeason('2.3', '2.10')).toBeLessThan(0);
  expect(compareSeason('2.3', '2.3')).toBe(0);
});
