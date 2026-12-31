import { create } from 'zustand';
import { apiRequest } from '../hooks/use-api.js';
import { canUseAi } from '../lib/shared-project.js';
import { useVaultStore } from './vault-store.js';

/** What a module list says that the rest of the app needs of it. */
interface NamedModule {
  id: string;
  name: string;
  linkedKey?: string;
  madeFor?: string;
}

/**
 * Names and picked keys from the latest module list, keyed by module or instance
 * id, so labels built outside React (a run toast) can name an instance the way the
 * person called it. Filled by `useModules`, Global Config and the module settings
 * panel, and by `loadLinkedKeys` where none of them is on screen.
 */
interface ModuleNamesStore {
  names: Readonly<Record<string, string>>;
  /**
   * The key that each instance names, for those that name one. `undefined` until a
   * module list was read: then nobody knows which key an instance runs on, and
   * nothing may be said about it. In React, `useLinkedKeys` gets them.
   */
  linkedKeys?: Readonly<Record<string, string>>;
  /** The instances that were made for NARN Freeway. */
  freewayInstances: readonly string[];
  remember: (modules: readonly NamedModule[]) => void;
}

export const useModuleNamesStore = create<ModuleNamesStore>((set) => ({
  names: {},
  // Somebody with an access key can't read the list, and has nothing to do with keys.
  linkedKeys: canUseAi ? undefined : {},
  freewayInstances: [],
  remember: (modules) => {
    set({
      names: Object.fromEntries(modules.map((m) => [m.id, m.name])),
      linkedKeys: Object.fromEntries(
        modules.flatMap(({ id, linkedKey }) => (linkedKey ? [[id, linkedKey]] : [])),
      ),
      freewayInstances: modules.filter((m) => m.madeFor === 'freeway').map((m) => m.id),
    });
  },
}));

/** The state of the vault that the links were last loaded for. */
let loadedFor = 0;
let loading: Promise<void> | undefined;

async function load(): Promise<void> {
  const version = useVaultStore.getState().credentialVersion;
  const before = useModuleNamesStore.getState().linkedKeys;
  const answer = await apiRequest<{ modules: NamedModule[] } | NamedModule[]>('/modules');
  // A list that somebody else read meanwhile is newer than this one.
  if (useModuleNamesStore.getState().linkedKeys !== before) return;
  useModuleNamesStore.getState().remember(Array.isArray(answer) ? answer : answer.modules);
  loadedFor = version;
}

/**
 * Sees to it that `linkedKeys` is there. It is read again after a key was saved or
 * removed, because the server writes down which instances ran on a removed one.
 */
export async function loadLinkedKeys(): Promise<void> {
  const isMissing = () =>
    useModuleNamesStore.getState().linkedKeys === undefined ||
    loadedFor !== useVaultStore.getState().credentialVersion;
  while (isMissing()) {
    loading ??= load().finally(() => (loading = undefined));
    await loading;
  }
}
