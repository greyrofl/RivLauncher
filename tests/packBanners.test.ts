import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import { api } from '../src/api';
import { getPackBanners, pickPackBanner } from '../src/packBanners';
import { useLauncherStore as store } from '../src/store';
import type { LauncherConfig, PackAssets, ServerPack } from '../src/types';

const baseAssets: PackAssets = { sidebar_icon: '/icon.png', main_logo: '/logo.png' };
const forest = '/forest.jpg';
const mountains = '/mountains.jpg';
const fields = '/fields.jpg';

function pack(id: string, assets: PackAssets, family?: string): ServerPack {
  return {
    id, name: id, version: '1.0.0', mc_version: '1.20.1', modloader: 'Forge',
    download_url: '/pack.zip', assets, family,
  };
}

const config: LauncherConfig = {
  launcher_name: 'Riv Launcher',
  wiki: [],
  server_packs: [
    pack('riv_a', { ...baseAssets, background_banners: [forest, mountains] }, 'riv'),
    pack('riv_b', { ...baseAssets, background_banner: fields }, 'riv'),
    pack('nova_a', { ...baseAssets, background_banner: [fields, mountains] }),
  ],
};

afterEach(() => {
  mock.restore();
  store.setState(store.getInitialState(), true);
});

test('reads lists and preserves the legacy banner fallback', () => {
  expect(getPackBanners({
    ...baseAssets, background_banners: ['', ` ${forest} `, forest, mountains],
    background_banner: fields,
  })).toEqual([forest, mountains]);
  expect(getPackBanners({ ...baseAssets, background_banner: [forest, mountains] }))
    .toEqual([forest, mountains]);
  expect(pickPackBanner({ ...baseAssets, background_banners: [' '], background_banner: fields }))
    .toBe(fields);
  expect(pickPackBanner(baseAssets)).toBeUndefined();
});

test('selects a banner at startup and draws again when returning to the tab', async () => {
  spyOn(api, 'fetchConfig').mockResolvedValue(config);
  spyOn(api, 'getLauncherVersion').mockResolvedValue('1.0.0');
  spyOn(api, 'getInstanceInfo').mockResolvedValue({ installed: false });
  const random = spyOn(Math, 'random').mockReturnValueOnce(0).mockReturnValue(0.99);

  await store.getState().fetchConfig();
  expect(store.getState().selectedPackBanner).toBe(forest);

  // Updates and clicks on the already open tab do not roll again.
  store.getState().setPackState('riv_a', { status: 'installed' });
  store.getState().selectFamily('riv');
  expect(store.getState().selectedPackBanner).toBe(forest);
  expect(random).toHaveBeenCalledTimes(1);

  store.getState().selectPack('riv_b');
  expect(store.getState().selectedPackBanner).toBe(fields);
  store.getState().togglePackHidden('nova_a');
  store.getState().selectFamily('nova_a');
  expect(store.getState().selectedPackBanner).toBe(mountains);
  store.getState().selectFamily('riv');
  expect(store.getState().selectedPackBanner).toBe(mountains);
  expect(random).toHaveBeenCalledTimes(3);
});

test('draws only when opening a tab from the packs menu', async () => {
  spyOn(api, 'getAllInstalledVersions').mockResolvedValue({});
  const random = spyOn(Math, 'random').mockReturnValue(0);
  await store.getState().setConfig(config);

  store.getState().setShowPacksMenu(true);
  store.getState().selectPack('nova_a');
  expect(random).toHaveBeenCalledTimes(1);
  store.getState().setShowPacksMenu(false);
  expect(store.getState().selectedPackBanner).toBe(fields);
  expect(random).toHaveBeenCalledTimes(2);

  // Reopen the same tab via the sidebar while the menu covers it.
  store.getState().setShowPacksMenu(true);
  random.mockReturnValue(0.99);
  store.getState().togglePackHidden('nova_a');
  store.getState().selectFamily('nova_a');
  expect(store.getState().showPacksMenu).toBe(false);
  expect(store.getState().selectedPackBanner).toBe(mountains);
  expect(random).toHaveBeenCalledTimes(3);
});
