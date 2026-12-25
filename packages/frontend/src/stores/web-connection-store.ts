/** How the copies of web projects are doing, for the pages that show it. */
import { useEffect } from 'react';
import type { WebState } from '@zercade-dev/narn-shared';
import { create } from 'zustand';
import { readWebState } from '../lib/web-connection.js';

interface WebConnectionStore {
  /** `null` until it is loaded. */
  state: WebState | null;
  hasFailed: boolean;
  load: (options?: { ask: boolean }) => Promise<void>;
  /** Takes what the server answered to a change. */
  show: (state: WebState) => void;
}

/** An older answer may not know the latest change yet, so only the newest one counts. */
let newest = 0;

export const useWebConnection = create<WebConnectionStore>()((set) => ({
  state: null,
  hasFailed: false,

  load: async ({ ask } = { ask: false }) => {
    const request = ++newest;
    try {
      const state = await readWebState(ask);
      if (request === newest) set({ state, hasFailed: false });
    } catch {
      if (request === newest) set({ hasFailed: true });
    }
  },

  show: (state) => {
    newest += 1;
    set({ state, hasFailed: false });
  },
}));

/** Keeps the state up to date for as long as somebody can see it. */
export function useWebState({ ask, everyMs }: { ask: boolean; everyMs: number }): WebState | null {
  const state = useWebConnection((s) => s.state);
  const load = useWebConnection((s) => s.load);
  useEffect(() => {
    let isOver = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // The next look waits for the answer to this one, which can take a while when offline.
    const look = async (): Promise<void> => {
      if (document.visibilityState === 'visible') await load({ ask });
      if (!isOver) timer = setTimeout(() => void look(), everyMs);
    };
    void look();
    return () => {
      isOver = true;
      clearTimeout(timer);
    };
  }, [load, ask, everyMs]);
  return state;
}
