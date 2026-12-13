import { afterEach, beforeEach, expect, mock, spyOn, test } from 'bun:test';
import { accentContrast } from '../src/accents';
import { api } from '../src/api';
import { useLauncherStore as store } from '../src/store';

const css = new Map<string, string>();
const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');

beforeEach(() => {
  css.clear();
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { documentElement: { style: { setProperty: (name: string, value: string) => css.set(name, value) } } },
  });
});

afterEach(() => {
  if (previousDocument) Object.defineProperty(globalThis, 'document', previousDocument);
  else Reflect.deleteProperty(globalThis, 'document');
  mock.restore();
  store.setState(store.getInitialState(), true);
});

test('uses the chosen button foreground, otherwise keeps automatic contrast', () => {
  expect(accentContrast('255 255 255')).toBe('#0A0A0F');
  expect(accentContrast('0 0 0')).toBe('#FFFFFF');
  expect(accentContrast('255 255 255', 'white')).toBe('#FFFFFF');
  expect(accentContrast('0 0 0', 'black')).toBe('#000000');
});

test('applies and persists a custom button tone and restores automatic contrast for presets', async () => {
  const rgb = '214 124 100';
  const customAccents = [
    { name: 'Светлый текст', rgb, buttonTone: 'white' as const },
    { name: 'Тёмный текст', rgb, buttonTone: 'black' as const },
  ];
  spyOn(api, 'loadSettings').mockResolvedValue({ accentColor: rgb, accentButtonTone: 'white', customAccents });
  const save = spyOn(api, 'saveSettings').mockResolvedValue(undefined);

  await store.getState().loadSettings();
  expect(css.get('--riv-on-accent')).toBe('#FFFFFF');
  expect(store.getState().settings.customAccents).toEqual(customAccents);

  store.getState().setAccent(rgb, 'black');
  expect(css.get('--riv-accent')).toBe(rgb);
  expect(css.get('--riv-on-accent')).toBe('#000000');
  expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ accentColor: rgb, accentButtonTone: 'black', customAccents }));

  store.getState().setAccent('lime');
  expect(css.get('--riv-on-accent')).toBe('#0A0A0F');
  expect(store.getState().settings.accentButtonTone).toBeUndefined();
});

test('reset removes an active override without removing saved custom colors', async () => {
  const customAccents = [{ name: 'Белый текст', rgb: '68 90 217', buttonTone: 'white' as const }];
  spyOn(api, 'saveSettings').mockResolvedValue(undefined);
  spyOn(api, 'getTotalMemoryMB').mockResolvedValue(8192);

  await store.getState().saveSettings({
    ...store.getState().settings,
    accentColor: customAccents[0].rgb,
    accentButtonTone: customAccents[0].buttonTone,
    customAccents,
  });
  await store.getState().resetSettings();

  expect(store.getState().accent).toBe('lime');
  expect(css.get('--riv-on-accent')).toBe('#0A0A0F');
  expect(store.getState().settings.accentButtonTone).toBeUndefined();
  expect(store.getState().settings.customAccents).toEqual(customAccents);
});
