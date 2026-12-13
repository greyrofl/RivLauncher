import { useEffect, useRef, useState } from 'react';
import { useLauncherStore } from './store';
import { api } from './api';
import type { ServerPack } from './types';

/**
 * Ключ ассета логотипа сборки в Discord Developer Portal.
 * По умолчанию `pack_<id>`; в конфиге сборки можно задать свой
 * ключ полем `rpc_asset`. Недопустимые для ассета символы заменяем на «_».
 */
function packAssetKey(pack: ServerPack): string {
  const raw = pack.rpc_asset || pack.id;
  return raw.replace(/[^A-Za-z0-9_]/g, '_');
}

/**
 * Discord Rich Presence: следит за состоянием лаунчера и обновляет плитку.
 *
 * Формат плитки:
 *   Riv launcher          — название приложения (задаётся app id в Discord)
 *   <статус> • <ник> [• Devmode]
 *   <страница лаунчера>   — «Страница сборки» или «Меню всех сборок»,
 *                           а во время игры — название запущенной сборки
 *
 * Когда игра запущена, вместо иконки лаунчера показывается логотип сборки
 * (ассет `pack_<id>` из Discord Developer Portal).
 * Пока игрок не залогинен, ник в плитке не показываем.
 */
export default function useDiscordRpc() {
  const selectedPackId = useLauncherStore((s) => s.selectedPackId);
  const packs = useLauncherStore((s) => s.packs);
  const downloadingPackId = useLauncherStore((s) => s.downloadingPackId);
  const runningPackId = useLauncherStore((s) => s.runningPackId);
  const showPacksMenu = useLauncherStore((s) => s.showPacksMenu);
  const account = useLauncherStore((s) => s.account);
  const devMode = useLauncherStore((s) => s.devMode);

  // Старт «играет» — с момента фактического запуска процесса Minecraft,
  // чтобы таймер не тикал во время загрузки/подготовки.
  const playStart = useRef<number | null>(null);
  useEffect(() => {
    playStart.current = runningPackId ? Date.now() : null;
  }, [runningPackId]);

  // Возврат фокуса в лаунчер — повод переустановить плитку: Discord мог
  // перезапуститься (или обронил соединение), пока окно было в фоне.
  const [focusTick, setFocusTick] = useState(0);
  useEffect(() => {
    const onFocus = () => setFocusTick((v) => v + 1);
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  useEffect(() => {
    const parts: string[] = [];

    if (runningPackId) {
      parts.push('Играет в Minecraft');
    } else if (downloadingPackId) {
      parts.push('Скачивает сборку');
    } else {
      parts.push('В меню лаунчера');
    }

    if (account?.name) parts.push(account.name);
    if (devMode) parts.push('Devmode');

    const details = parts.join(' • ');

    // Играемая сборка приоритетнее открытой; когда игрок не в игре,
    // показываем текущую страницу лаунчера.
    const packId = runningPackId || downloadingPackId || selectedPackId;
    const pack = packs.find((p) => p.id === packId);
    const inGame = !!runningPackId;

    const state = inGame
      ? pack?.name
      : showPacksMenu
        ? 'Меню всех сборок'
        : 'Страница сборки';

    // Логотип сборки — только во время игры. В меню крупная картинка
    // остаётся стандартной иконкой приложения (лого лаунчера).
    const largeImage = inGame && pack ? `pack_${packAssetKey(pack)}` : undefined;
    const largeText = inGame ? pack?.name : undefined;

    const startTimestamp = inGame ? playStart.current ?? undefined : undefined;

    api
      .setDiscordPresence({ details, state, startTimestamp, largeImage, largeText })
      .catch((e) => {
        console.log('[discord-rpc] setDiscordPresence error:', e);
      });
    // packStates намеренно не в зависимостях: проценты скачивания меняются
    // каждые ~200 мс, а для статуса хватает downloading/runningPackId
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPackId, downloadingPackId, runningPackId, showPacksMenu, packs, account, devMode, focusTick]);
}
