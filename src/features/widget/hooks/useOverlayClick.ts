// Dispatches click-through overlay clicks from Rust onto elements marked with [data-overlay-click].
import { useEffect } from 'react';
import { nativeEvents } from '../../../platform/index.ts';

export function useOverlayClick(moveMode: boolean) {
  useEffect(() => {
    if (moveMode) return;
    const off = nativeEvents.overlayClick(({ x, y }) => {
      const target = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-overlay-click]');
      target?.click();
    });
    return () => { void off.then((fn) => fn()); };
  }, [moveMode]);
}
