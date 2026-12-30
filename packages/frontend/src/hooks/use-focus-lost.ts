import { useLayoutEffect, useRef, type RefObject } from 'react';

/** Calls `onFocusLost` when the element of `ref` goes away while the keyboard is on it. */
export function useFocusLost(ref: RefObject<HTMLElement | null>, onFocusLost: () => void): void {
  const onFocusLostRef = useRef(onFocusLost);
  // A layout effect is cleaned up before its element leaves the page. Later the
  // focus is on the page itself, and nobody could tell where it was.
  useLayoutEffect(() => {
    const element = ref.current;
    const lost = onFocusLostRef.current;
    return () => {
      if (element !== null && element === document.activeElement) lost();
    };
  }, [ref]);
}
