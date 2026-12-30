import { useEffect } from 'react';

/** How many parts of the page have something that would be lost with it. */
let unsaved = 0;
let hasAgreed = false;

function ask(event: BeforeUnloadEvent): void {
  if (!hasAgreed) event.preventDefault();
  // The browser can bring the page back as it was, and then it counts again.
  hasAgreed = false;
}

/** Has the browser ask before the page is left, as long as something would be lost. */
export function useAskBeforeLeaving(somethingWouldBeLost: boolean): void {
  useEffect(() => {
    if (!somethingWouldBeLost) return;
    if (unsaved++ === 0) window.addEventListener('beforeunload', ask);
    return () => {
      if (--unsaved === 0) window.removeEventListener('beforeunload', ask);
    };
  }, [somethingWouldBeLost]);
}

/** For a question of our own, where the one of the browser would come too late. */
export const somethingWouldBeLost = (): boolean => unsaved > 0;

/** Goes to another page. The person has agreed already, so the browser doesn't ask again. */
export function leaveFor(address: string): void {
  hasAgreed = somethingWouldBeLost();
  globalThis.location.assign(address);
}
