import { create } from 'zustand';
import { apiRequest } from '../hooks/use-api.js';
import { canUseAi } from '../lib/shared-project.js';
import { useVaultStore } from './vault-store.js';

/** What a module list says that the rest of the app needs of it. */
interface NamedModule {
  id: string;
  name: string;
  linkedKey?: string;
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
  /**
   * The instance that somebody chose for NARN Freeway, by provider. `undefined` until
   * it was read, which `useLinkedKeys` sees to as well. A provider without one is on
   * "Automatic".
   */
  freewayChoices?: Readonly<Record<string, string>>;
  /** The last try to read the above got no answer. */
  loadFailed: boolean;
  remember: (modules: readonly NamedModule[]) => void;
  /** An instance names another key now. The next module list says the same. */
  noteLink: (instanceId: string, vaultKey: string) => void;
}

export const useModuleNamesStore = create<ModuleNamesStore>((set) => ({
  names: {},
  // Somebody with an access key can't read them, and has nothing to do with keys.
  linkedKeys: canUseAi ? undefined : {},
  freewayChoices: canUseAi ? undefined : {},
  loadFailed: false,
  remember: (modules) => {
    const names = Object.fromEntries(modules.map((m) => [m.id, m.name]));
    set(({ freewayChoices }) => ({
      names,
      linkedKeys: Object.fromEntries(
        modules.flatMap(({ id, linkedKey }) => (linkedKey ? [[id, linkedKey]] : [])),
      ),
      // The server forgets a choice together with its instance.
      freewayChoices:
        freewayChoices &&
        Object.fromEntries(Object.entries(freewayChoices).filter(([, id]) => id in names)),
    }));
  },
  noteLink: (instanceId, vaultKey) =>
    set(({ linkedKeys }) =>
      linkedKeys ? { linkedKeys: { ...linkedKeys, [instanceId]: vaultKey } } : {},
    ),
}));

/** The state of the vault that the links were last loaded for. */
let loadedFor: number | undefined = 0;
let loading: Promise<void> | undefined;

async function load(): Promise<void> {
  const vault = useVaultStore.getState();
  // A key that was saved in another tab too, or its link would lead to a missing one.
  if (loadedFor === undefined && vault.unlocked) {
    await vault.refresh({ background: true }).catch(() => {});
  }
  const version = useVaultStore.getState().credentialVersion;
  const before = useModuleNamesStore.getState();
  const [list, settings] = await Promise.allSettled([
    apiRequest<{ modules: NamedModule[] } | NamedModule[]>('/modules'),
    apiRequest<{ freewayInstanceOverrides?: Record<string, string> }>('/global-config/settings'),
  ]);
  // What somebody else has read or changed meanwhile is newer than these answers.
  const now = useModuleNamesStore.getState();
  const isListNew = now.linkedKeys === before.linkedKeys;
  const areChoicesNew = now.freewayChoices === before.freewayChoices;
  if (list.status === 'fulfilled' && isListNew) {
    now.remember(Array.isArray(list.value) ? list.value : list.value.modules);
  }
  if (settings.status === 'fulfilled' && areChoicesNew) {
    useModuleNamesStore.setState({
      freewayChoices: settings.value?.freewayInstanceOverrides ?? {},
    });
  }
  const failed = [list, settings].find((one) => one.status === 'rejected');
  useModuleNamesStore.setState({ loadFailed: failed !== undefined });
  if (failed) throw failed.reason;
  if (isListNew && areChoicesNew) loadedFor = version;
}

/**
 * Sees to it that `linkedKeys` and `freewayChoices` are there. They are read again
 * after a key was saved or removed, because the server writes down which instances ran
 * on a removed one.
 */
export async function loadLinkedKeys(): Promise<void> {
  const isMissing = () => {
    const { linkedKeys, freewayChoices } = useModuleNamesStore.getState();
    return (
      linkedKeys === undefined ||
      freewayChoices === undefined ||
      loadedFor !== useVaultStore.getState().credentialVersion
    );
  };
  while (isMissing()) {
    loading ??= load().finally(() => (loading = undefined));
    await loading;
  }
}

/** Has the next {@link loadLinkedKeys} read them again. What is known stays until then. */
export function outdateLinkedKeys(): void {
  if (canUseAi) loadedFor = undefined;
}
