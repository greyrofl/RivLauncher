import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import { api, type AuthResponse } from '../src/api';
import { isTransientAuthError, useLauncherStore as store } from '../src/store';

const authResponse: AuthResponse = {
  accessToken: 'mc-access-token',
  clientToken: 'mc-client-token',
  selectedProfile: { id: 'player-uuid', name: 'Player' },
};

afterEach(() => {
  mock.restore();
  store.setState(store.getInitialState(), true);
});

test('classifies network/timeout failures as transient but not rejected tokens', () => {
  expect(isTransientAuthError('Не удалось подключиться к серверу авторизации: сервер не ответил вовремя. Попробуйте ещё раз.')).toBe(true);
  expect(isTransientAuthError('error sending request: operation timed out')).toBe(true);
  expect(isTransientAuthError('Ошибка сервера авторизации.')).toBe(true);
  expect(isTransientAuthError('Invalid token')).toBe(false);
  expect(isTransientAuthError('ForbiddenOperationException')).toBe(false);
});

test('login finishes without waiting for the secondary Drasl login', async () => {
  let resolveDrasl!: (value: unknown) => void;
  const draslPromise = new Promise((resolve) => {
    resolveDrasl = resolve;
  });
  spyOn(api, 'authenticate').mockResolvedValue(authResponse);
  const draslSpy = spyOn(api, 'draslLogin').mockReturnValue(draslPromise);
  spyOn(api, 'saveSettings').mockResolvedValue(undefined);
  spyOn(api, 'fetchAccountStats').mockResolvedValue({});

  const loggedIn = await store.getState().login('Player', 'secret');

  expect(loggedIn).toBe(true);
  expect(draslSpy).toHaveBeenCalledTimes(1);
  expect(store.getState().account?.accessToken).toBe('mc-access-token');
  expect(store.getState().loggingIn).toBe(false);

  resolveDrasl({ apiToken: 'drasl-token', user: { players: [{ uuid: 'player-uuid' }] } });
  await draslPromise;
  await Promise.resolve();
  expect(store.getState().settings.draslApiToken).toBe('drasl-token');
});

test('refreshAccount keeps the session on a network timeout', async () => {
  store.setState({
    ...store.getState(),
    account: { id: 'player-uuid', name: 'Player', accessToken: 'old', clientToken: 'client' },
  });
  spyOn(api, 'refreshAccount').mockRejectedValue(
    new Error('Не удалось подключиться к серверу авторизации: сервер не ответил вовремя. Попробуйте ещё раз.'),
  );
  spyOn(api, 'saveSettings').mockResolvedValue(undefined);

  await store.getState().refreshAccount();

  expect(store.getState().account?.accessToken).toBe('old');
});

test('refreshAccount logs out when the token is rejected', async () => {
  store.setState({
    ...store.getState(),
    account: { id: 'player-uuid', name: 'Player', accessToken: 'old', clientToken: 'client' },
  });
  spyOn(api, 'refreshAccount').mockRejectedValue(new Error('Invalid token'));
  spyOn(api, 'saveSettings').mockResolvedValue(undefined);

  await store.getState().refreshAccount();

  expect(store.getState().account).toBeNull();
});
