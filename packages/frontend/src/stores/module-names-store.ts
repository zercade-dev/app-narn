import { create } from 'zustand';

/**
 * Display names from the latest module list, keyed by module or instance id,
 * so labels built outside React (a run toast) can name an instance the way the
 * person called it. Filled by every successful module-list fetch that
 * is still current: `useModules`, Global Config and the module settings panel.
 */
interface ModuleNamesStore {
  names: Readonly<Record<string, string>>;
  remember: (modules: readonly { id: string; name: string }[]) => void;
}

export const useModuleNamesStore = create<ModuleNamesStore>((set) => ({
  names: {},
  remember: (modules) => {
    set({ names: Object.fromEntries(modules.map((m) => [m.id, m.name])) });
  },
}));
