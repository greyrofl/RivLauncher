import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

/** Длительность exit-анимации, мс. Синхронизирована с .animate-fade-out в index.css. */
export const MODAL_EXIT_MS = 240;

interface ModalProps {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  /** Классы карточки: glass/border/padding/ширина задаются снаружи. */
  cardClassName?: string;
  /** Закрытие кликом по затемнению. */
  closeOnBackdrop?: boolean;
  /** Закрытие по Esc. */
  closeOnEsc?: boolean;
  /** z-index корневого слоя. */
  zIndex?: number;
}

/**
 * Оболочка модалки с плавным входом и выходом: держит компонент смонтированным
 * ещё MODAL_EXIT_MS после open=false, пока играет exit-анимация.
 */
export default function Modal({
  open,
  onClose,
  children,
  cardClassName = '',
  closeOnBackdrop = true,
  closeOnEsc = true,
  zIndex = 50,
}: ModalProps) {
  const [mounted, setMounted] = useState(open);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    if (open) {
      setMounted(true);
      setClosing(false);
      return;
    }
    if (mounted) {
      setClosing(true);
      const t = setTimeout(() => {
        setMounted(false);
        setClosing(false);
      }, MODAL_EXIT_MS);
      return () => clearTimeout(t);
    }
  }, [open, mounted]);

  useEffect(() => {
    if (!open || !closeOnEsc) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, closeOnEsc, onClose]);

  if (!mounted) return null;

  return (
    <div
      className={`fixed inset-0 flex items-center justify-center bg-black/60 backdrop-blur-sm ${
        closing ? 'animate-fade-out' : 'animate-fade-bg'
      }`}
      style={{ zIndex }}
      onMouseDown={(e) => {
        if (closeOnBackdrop && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`${closing ? 'animate-modal-out' : 'animate-modal-in'} ${cardClassName}`}
      >
        {children}
      </div>
    </div>
  );
}
