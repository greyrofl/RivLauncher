import { useEffect, useState } from 'react';

/**
 * Держит true ещё duration мс после того, как show стал false —
 * за это время успевает проиграть exit-анимация. Используется для
 * PacksMenu и ConsoleOverlay, которые живут в основном дереве App.
 */
export function useDelayedUnmount(show: boolean, duration: number): boolean {
  const [visible, setVisible] = useState(show);

  useEffect(() => {
    if (show) {
      setVisible(true);
      return;
    }
    const t = setTimeout(() => setVisible(false), duration);
    return () => clearTimeout(t);
  }, [show, duration]);

  return visible;
}
