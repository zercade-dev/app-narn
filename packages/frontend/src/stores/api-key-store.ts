/**
 * The person's NARN API keys. The page that lists them and the dialog that
 * makes a new one share them, because the dialog isn't part of the page.
 */
import { create } from 'zustand';
import type { ApiKeySummary } from '@zercade-dev/narn-shared';
import { listApiKeys } from '../lib/api-keys.js';

interface ApiKeyStore {
  /** Newest first, with the ones that are over. `null` until they are loaded. */
  keys: ApiKeySummary[] | null;
  isLoading: boolean;
  /** How many times in a row loading them failed. */
  failures: number;
  /** Whether the dialog for a new key is open. */
  isCreating: boolean;
  load: () => Promise<void>;
  setIsCreating: (isCreating: boolean) => void;
}

/** An older request may not know the latest change yet, so only the newest one counts. */
let newest = 0;

export const useApiKeyStore = create<ApiKeyStore>()((set) => ({
  keys: null,
  isLoading: false,
  failures: 0,
  isCreating: false,

  load: async () => {
    const request = ++newest;
    set({ isLoading: true });
    try {
      const keys = await listApiKeys();
      if (request === newest) set({ keys, isLoading: false, failures: 0 });
    } catch {
      if (request === newest) set((s) => ({ isLoading: false, failures: s.failures + 1 }));
    }
  },

  setIsCreating: (isCreating) => set({ isCreating }),
}));
