import { expect, test } from 'bun:test';
import { normalizePatches } from '../src/patches';

test('normalizes configuration patches and drops invalid entries', () => {
  expect(normalizePatches([
    { id: ' fix ', url: ' https://example.org/patch.zip ', version: ' 2 ', sha1: ' ABC ', remove: [' mods/old.jar ', '', 42] },
    { url: 'javascript:alert(1)' },
    null,
    { url: 'https://example.org/simple.zip' },
  ])).toEqual([
    { id: 'fix', url: 'https://example.org/patch.zip', version: '2', sha1: 'ABC', remove: ['mods/old.jar'] },
    { url: 'https://example.org/simple.zip' },
  ]);
  expect(normalizePatches(null)).toEqual([]);
  expect(normalizePatches({ url: 'https://example.org' })).toEqual([]);
});
