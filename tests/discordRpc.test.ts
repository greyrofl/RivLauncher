import { expect, test } from 'bun:test';
import {
  buildDiscordPresence,
  packDisplayName,
  packLogoAssetKey,
  sanitizeDiscordAssetKey,
  sanitizeDiscordButtons,
} from '../src/discordPresence';
import type { ServerPack } from '../src/types';

const pack = (id: string, name: string, extra: Partial<ServerPack> = {}): ServerPack => ({
  id,
  name,
  version: '1.0.0',
  mc_version: '1.20.1',
  modloader: 'forge',
  download_url: 'https://example.invalid/pack.zip',
  assets: { sidebar_icon: '', main_logo: '' },
  ...extra,
});

const packs = [
  pack('riv_underforge', '2.3 RIVCRAFT: UNDERFORGE'),
  pack('riv_magic', 'RIVCRAFT: MAGIC', { rpc_asset: 'pack_magic_custom' }),
];

const base = {
  packs,
  selectedPackId: 'riv_underforge',
  downloadingPackId: null,
  runningPackId: null,
  gameStartedAt: null,
  showPacksMenu: false,
  accountName: 'Player',
  devMode: false,
};

test('menu presence uses launcher icon and page state', () => {
  expect(buildDiscordPresence(base)).toEqual({
    details: 'В меню лаунчера • Player',
    state: 'Страница сборки',
    startTimestamp: undefined,
    largeImage: undefined,
    largeText: undefined,
  });
  expect(buildDiscordPresence({ ...base, showPacksMenu: true }).state).toBe('Меню всех сборок');
});

test('launching shows pack logo and launch status without timer', () => {
  const presence = buildDiscordPresence({ ...base, runningPackId: 'riv_underforge' });
  expect(presence.details).toBe('Запускает Minecraft • Player');
  expect(presence.state).toBe('RIVCRAFT: UNDERFORGE');
  expect(presence.largeImage).toBe('pack_riv_underforge');
  expect(presence.largeText).toBe('RIVCRAFT: UNDERFORGE');
  expect(presence.startTimestamp).toBeUndefined();
});

test('in-game presence shows pack logo and timer from actual process start', () => {
  const presence = buildDiscordPresence({
    ...base,
    runningPackId: 'riv_underforge',
    gameStartedAt: 1700000000000,
    devMode: true,
  });
  expect(presence).toEqual({
    details: 'Играет в Minecraft • Player • Devmode',
    state: 'RIVCRAFT: UNDERFORGE',
    startTimestamp: 1700000000000,
    largeImage: 'pack_riv_underforge',
    largeText: 'RIVCRAFT: UNDERFORGE',
  });
});

test('strips the version prefix from the pack name shown in Discord', () => {
  expect(packDisplayName(packs[0])).toBe('RIVCRAFT: UNDERFORGE');
  expect(packDisplayName(pack('x', '2.2 RIVCRAFT: Better Vanilla'))).toBe('RIVCRAFT: Better Vanilla');
  expect(packDisplayName(pack('y', 'RIVCRAFT: VANILLA'))).toBe('RIVCRAFT: VANILLA');
});

test('adds up to two valid configurable buttons and drops invalid ones', () => {
  const buttons = sanitizeDiscordButtons([
    { label: '  Сайт  ', url: 'https://rivcraft.ru' },
    { label: 'Плохая', url: 'javascript:alert(1)' },
    { label: 'Discord', url: 'https://discord.gg/rivlauncher' },
    { label: 'Третья', url: 'https://example.org' },
  ]);
  expect(buttons).toEqual([
    { label: 'Сайт', url: 'https://rivcraft.ru' },
    { label: 'Discord', url: 'https://discord.gg/rivlauncher' },
  ]);
  const presence = buildDiscordPresence({
    ...base,
    runningPackId: 'riv_underforge',
    gameStartedAt: 1700000000000,
    buttons,
  });
  expect(presence.buttons).toEqual(buttons);
});

test('explicit rpc_asset overrides the default pack_<id> key', () => {
  const presence = buildDiscordPresence({
    ...base,
    runningPackId: 'riv_magic',
    gameStartedAt: 1,
  });
  expect(presence.largeImage).toBe('pack_magic_custom');
});

test('download status names the pack but keeps the launcher icon', () => {
  const presence = buildDiscordPresence({ ...base, downloadingPackId: 'riv_magic' });
  expect(presence.details).toBe('Скачивает сборку • Player');
  expect(presence.state).toBe('RIVCRAFT: MAGIC');
  expect(presence.largeImage).toBeUndefined();
});

test('asset keys are sanitized for Discord', () => {
  expect(sanitizeDiscordAssetKey('pack-Riv Magic')).toBe('pack_Riv_Magic');
  expect(packLogoAssetKey(pack('riv vanilla-12', 'X'))).toBe('pack_riv_vanilla_12');
  expect(packLogoAssetKey(pack('x', 'X', { rpc_asset: 'custom-key' }))).toBe('custom_key');
});
