import { useEffect, useState } from 'react';
import { useLauncherStore } from './store';
import { api } from './api';
import { buildDiscordPresence } from './discordPresence';

/**
 * Discord Rich Presence: следит за состоянием лаунчера и обновляет плитку.
 *
 * Во время игры показываем логотип запущенной сборки вместо лого лаунчера,
 * статус «Играет в Minecraft» и таймер с фактического старта процесса Java.
 * Пока игра готовится к запуску — статус «Запускает Minecraft» и тот же логотип.
 */
export default function useDiscordRpc() {
  const selectedPackId = useLauncherStore((s) => s.selectedPackId);
  const packs = useLauncherStore((s) => s.packs);
  const downloadingPackId = useLauncherStore((s) => s.downloadingPackId);
  const runningPackId = useLauncherStore((s) => s.runningPackId);
  const gameStartedAt = useLauncherStore((s) => s.gameStartedAt);
  const showPacksMenu = useLauncherStore((s) => s.showPacksMenu);
  const account = useLauncherStore((s) => s.account);
  const devMode = useLauncherStore((s) => s.devMode);
  const rpcButtons = useLauncherStore((s) => s.config?.rpc_buttons);

  // Возврат фокуса в лаунчер — повод переустановить плитку: Discord мог
  // перезапуститься (или обронил соединение), пока окно было в фоне.
  const [focusTick, setFocusTick] = useState(0);
  useEffect(() => {
    const onFocus = () => setFocusTick((v) => v + 1);
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  useEffect(() => {
    const presence = buildDiscordPresence({
      packs,
      selectedPackId,
      downloadingPackId,
      runningPackId,
      gameStartedAt,
      showPacksMenu,
      accountName: account?.name,
      devMode,
      buttons: rpcButtons,
    });

    api.setDiscordPresence(presence).catch((e) => {
      console.log('[discord-rpc] setDiscordPresence error:', e);
    });
    // packStates намеренно не в зависимостях: проценты скачивания меняются
    // каждые ~200 мс, а для статуса хватает downloading/runningPackId
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    selectedPackId,
    downloadingPackId,
    runningPackId,
    gameStartedAt,
    showPacksMenu,
    packs,
    account,
    devMode,
    rpcButtons,
    focusTick,
  ]);
}
