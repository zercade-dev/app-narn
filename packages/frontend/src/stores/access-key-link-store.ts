/**
 * The access key that was just made, until its link was passed on. The server can't
 * show the link again, so it doesn't belong to the page that asked for it.
 */
import { create } from 'zustand';
import type { NewAccessKey } from '../lib/collab-api.js';

interface AccessKeyLinkStore {
  created: NewAccessKey | null;
  show: (created: NewAccessKey) => void;
  close: () => void;
}

export const useAccessKeyLinkStore = create<AccessKeyLinkStore>()((set) => ({
  created: null,
  show: (created) => set({ created }),
  close: () => set({ created: null }),
}));
