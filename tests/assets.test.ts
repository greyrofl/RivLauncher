import { expect, test } from 'bun:test';
import { assetUrl, collectAssetUrls } from '../src/assets';
import type { LauncherConfig } from '../src/types';

const config: LauncherConfig = {
  launcher_name: 'Riv',
  wiki: [],
  launcher_video: 'https://example.org/launcher.mp4',
  server_packs: [
    {
      id: 'riv_a', name: 'A', version: '1.0.0', mc_version: '1.20.1', modloader: 'Forge',
      download_url: 'https://example.org/pack.zip',
      assets: {
        sidebar_icon: ' https://example.org/icon.png ',
        main_logo: 'https://example.org/logo.png',
        wide_logo: 'https://example.org/wide.png',
        background_banner: 'https://example.org/old.jpg',
        background_banners: ['https://example.org/one.jpg', '', 'https://example.org/one.jpg', 'https://example.org/two.jpg'],
        background_video: 'https://example.org/pack.mp4',
      },
      addons: [{ id: 'a', name: 'A', download_url: 'https://example.org/addon.zip', banner: 'https://example.org/addon.jpg' }],
    },
    {
      id: 'riv_b', name: 'B', version: '1.0.0', mc_version: '1.20.1', modloader: 'Forge',
      download_url: 'https://example.org/pack2.zip',
      assets: {
        sidebar_icon: 'https://example.org/icon.png',
        main_logo: 'file:///logo.png',
      },
    },
  ],
};

test('validates a URL without changing the key used by the config', () => {
  expect(assetUrl(' https://example.org/a.png?v=1 ')).toBe('https://example.org/a.png?v=1');
  expect(assetUrl('file:///a.png')).toBeUndefined();
  expect(assetUrl('javascript:alert(1)')).toBeUndefined();
});

test('collects every displayed image once and skips videos and downloads', () => {
  expect(collectAssetUrls(config)).toEqual([
    'https://example.org/icon.png',
    'https://example.org/logo.png',
    'https://example.org/wide.png',
    'https://example.org/one.jpg',
    'https://example.org/two.jpg',
    'https://example.org/addon.jpg',
  ]);
  expect(collectAssetUrls(null)).toEqual([]);
});
