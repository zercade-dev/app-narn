import { accessFor, useProjectStore } from '../../stores/project-store.js';
import { useUiSettings } from '../../stores/ui-settings-store.js';
import { useViewStore, type Tab } from '../../stores/view-store.js';
import { currentMode, navigateOrOffer } from '../mode-gating.js';
import { vaultLockedEvent } from '../vault-events.js';
import type { LogAction } from './types.js';

/**
 * Actions read the store imperatively via `getState()` rather than a hook: the
 * registry is plain data built once at module load, not a React component.
 * `setActiveTab` already switches the shell back to the project view.
 */
export function openTab(tab: Tab, labelKey: string): LogAction {
  return { labelKey, run: () => navigateOrOffer({ kind: 'tab', tab }) };
}

/**
 * Leads to the modules of the project. Only its owner can change them, so there is
 * no way there for somebody it is shared with.
 */
export function openProjectModules(labelKey: string): LogAction | undefined {
  const projects = useProjectStore.getState();
  if (accessFor(projects, projects.activeProjectId).role === 'collaborator') return undefined;
  return {
    labelKey,
    run: () => navigateOrOffer({ kind: 'tab', tab: 'config', section: 'modules' }),
  };
}

export function openGlobalConfig(labelKey: string): LogAction {
  return { labelKey, run: () => navigateOrOffer({ kind: 'view', view: 'global-config' }) };
}

/**
 * Leads to where somebody can give Freeway a provider. Simple mode hides the
 * global settings with the Freeway panel, but has a card for it in the project.
 */
export function openFreeway(labelKey: string): LogAction {
  return {
    labelKey,
    run: () =>
      useViewStore.getState().openFreeway(currentMode() === 'simple' ? 'config' : 'global-config'),
  };
}

export function unlockVault(labelKey: string): LogAction {
  return { labelKey, run: () => globalThis.dispatchEvent(vaultLockedEvent({})) };
}

/** Reveals the raw log lines, for failures the friendly log can't explain. */
export function switchToRaw(labelKey: string): LogAction {
  return { labelKey, run: () => useUiSettings.getState().setConsoleRawMode(true) };
}
