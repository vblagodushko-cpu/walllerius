import { useEffect, useRef } from 'react';
import { ensureOverlayListener, pushOverlay, releaseOverlay } from '../utils/overlayBackGuard.js';

/** Поки шар відкритий, системна кнопка «назад» закриває його, а не сайт. */
export default function useOverlayBack(open, onClose) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return undefined;
    ensureOverlayListener();
    const entry = pushOverlay(() => closeRef.current?.());
    return () => {
      releaseOverlay(entry);
    };
  }, [open]);
}
