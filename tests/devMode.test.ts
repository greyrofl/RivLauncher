import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import { api, type DevConfigResponse } from '../src/api';
import { hasDevModeArg, removeDevModeArg } from '../src/devMode';
import { useLauncherStore as store } from '../src/store';
import type { LauncherConfig } from '../src/types';

const publicConfig: LauncherConfig = { launcher_name: 'Riv', wiki: [], server_packs: [] };
const devConfig = { ...publicConfig, launcher_name: 'Riv DEV' };
const argsWithDevMode = '-Dtest=true, --git, --github --git';
const ordinaryArgs = '-Dtest=true, --github';

function signInWithArgs(launchArgs: string) {
  store.setState({
    account: { id: 'player-id', name: 'Player', accessToken: 'minecraft', clientToken: 'client' },
    settings: { ...store.getState().settings, launchArgs, draslApiToken: 'drasl-token' },
  });
}

function mockPublicConfig() {
  spyOn(api, 'getLauncherVersion').mockResolvedValue('0.6.0');
  return spyOn(api, 'fetchConfig').mockResolvedValue(publicConfig);
}

afterEach(() => {
  mock.restore();
  store.setState(store.getInitialState(), true);
});

test('recognizes and removes only the standalone launcher flag', () => {
  expect(hasDevModeArg(argsWithDevMode)).toBe(true);
  expect(hasDevModeArg('--github,-Dvalue=--git,--git=false')).toBe(false);
  expect(removeDevModeArg(argsWithDevMode)).toBe(ordinaryArgs);
  expect(removeDevModeArg('--git, --git')).toBe('');
});

test('does not request the dev config without the flag or a Drasl session', async () => {
  const fetchPublic = mockPublicConfig();
  const fetchDev = spyOn(api, 'fetchDevConfig');

  signInWithArgs(ordinaryArgs);
  await store.getState().fetchConfig();
  signInWithArgs(argsWithDevMode);
  store.setState({ account: null });
  await store.getState().fetchConfig();

  expect(fetchDev).not.toHaveBeenCalled();
  expect(fetchPublic).toHaveBeenCalledTimes(2);
  expect(store.getState().devMode).toBe(false);
});

test('applies the authorized config without requesting the public file', async () => {
  signInWithArgs(argsWithDevMode);
  const fetchPublic = mockPublicConfig();
  const fetchDev = spyOn(api, 'fetchDevConfig').mockResolvedValue({ status: 'allowed', config: devConfig });

  await store.getState().fetchConfig();

  expect(fetchDev).toHaveBeenCalledWith('drasl-token');
  expect(fetchPublic).not.toHaveBeenCalled();
  expect(store.getState().config).toBe(devConfig);
  expect(store.getState().devMode).toBe(true);
});

test('on denial, persists the sanitized args before requesting a restart', async () => {
  signInWithArgs(argsWithDevMode);
  const fetchPublic = mockPublicConfig();
  spyOn(api, 'fetchDevConfig').mockResolvedValue({ status: 'denied' });
  const actions: string[] = [];
  spyOn(api, 'saveSettings').mockImplementation(async (settings) => {
    expect(settings.launchArgs).toBe(ordinaryArgs);
    expect(settings.draslApiToken).toBe('drasl-token');
    await Promise.resolve();
    actions.push('saved');
  });
  spyOn(api, 'restartLauncher').mockImplementation(async () => { actions.push('restart'); });

  await store.getState().fetchConfig();

  expect(actions).toEqual(['saved', 'restart']);
  expect(fetchPublic).not.toHaveBeenCalled();
  expect(store.getState().settings.launchArgs).toBe(ordinaryArgs);
});

test('falling back after a network failure leaves the flag and does not restart', async () => {
  signInWithArgs(argsWithDevMode);
  mockPublicConfig();
  spyOn(api, 'fetchDevConfig').mockResolvedValue({ status: 'unavailable' });
  const save = spyOn(api, 'saveSettings');
  const restart = spyOn(api, 'restartLauncher');

  await store.getState().fetchConfig();

  expect(save).not.toHaveBeenCalled();
  expect(restart).not.toHaveBeenCalled();
  expect(store.getState().settings.launchArgs).toBe(argsWithDevMode);
  expect(store.getState().config).toBe(publicConfig);
});

test('if saving fails, loads the public config rather than restart with the persisted flag', async () => {
  signInWithArgs(argsWithDevMode);
  mockPublicConfig();
  spyOn(api, 'fetchDevConfig').mockResolvedValue({ status: 'denied' });
  spyOn(api, 'saveSettings').mockRejectedValue('disk error');
  spyOn(console, 'warn').mockImplementation(() => {});
  const restart = spyOn(api, 'restartLauncher');

  await store.getState().fetchConfig();

  expect(restart).not.toHaveBeenCalled();
  expect(store.getState().config).toBe(publicConfig);
  expect(store.getState().devMode).toBe(false);
});

test('ignores an authorization response that arrives after sign-out', async () => {
  signInWithArgs(argsWithDevMode);
  mockPublicConfig();
  spyOn(api, 'saveSettings').mockResolvedValue(undefined);
  const { promise, resolve } = Promise.withResolvers<DevConfigResponse>();
  spyOn(api, 'fetchDevConfig').mockReturnValue(promise);

  const loading = store.getState().fetchConfig();
  await store.getState().logout();
  resolve({ status: 'allowed', config: devConfig });
  await loading;

  expect(store.getState().config).toBe(publicConfig);
  expect(store.getState().devMode).toBe(false);
});
