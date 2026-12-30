import { useEffect, type RefObject } from 'react';
import { useViewStore } from '../stores/view-store.js';

/**
 * Brings the place where Freeway is set up into view when `openFreeway` asked for
 * it, with the focus on its heading, so that a screen reader says where one is.
 * Returns whether that is still to be done, for a place that opens itself first.
 */
export function useFreewayFocus(heading: RefObject<HTMLElement | null>): boolean {
  const requested = useViewStore((s) => s.pendingFreewayFocus);
  const clear = useViewStore((s) => s.clearPendingFreewayFocus);
  useEffect(() => {
    if (!requested) return;
    clear();
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: 'start' });
  }, [requested, clear, heading]);
  return requested;
}
