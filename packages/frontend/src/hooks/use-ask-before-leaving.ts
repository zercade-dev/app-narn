import { useEffect } from 'react';

/** Has the browser ask before the page is left, as long as something would be lost. */
export function useAskBeforeLeaving(somethingWouldBeLost: boolean): void {
  useEffect(() => {
    if (!somethingWouldBeLost) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [somethingWouldBeLost]);
}
