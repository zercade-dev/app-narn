import { scoped } from './shared-project.js';

/**
 * A key that somebody picked for an instance in the web version and that still needs its
 * mark. The page of the vault, where that is chosen, is outside of the app, so this waits
 * in the tab until they are back.
 */
const PLACE = 'narn-picked-key';
/** Whoever comes back later has something else in mind. */
const LASTS_MS = 60 * 60 * 1000;

export interface PickedKey {
  instanceId: string;
  vaultKey: string;
  /** The key that the instance named then. With another one by now the pick is out of date. */
  before?: string;
}

export function keepPicked(picked: PickedKey): void {
  try {
    sessionStorage.setItem(scoped(PLACE), JSON.stringify({ ...picked, at: Date.now() }));
  } catch {
    // Then they pick it once more, and it has its mark.
  }
}

const isPicked = (left: unknown): left is PickedKey => {
  const { instanceId, vaultKey, before, at } = (left ?? {}) as Record<string, unknown>;
  return (
    typeof instanceId === 'string' &&
    typeof vaultKey === 'string' &&
    ['string', 'undefined'].includes(typeof before) &&
    typeof at === 'number' &&
    Math.abs(Date.now() - at) <= LASTS_MS
  );
};

export function forgetPicked(): void {
  try {
    sessionStorage.removeItem(scoped(PLACE));
  } catch {
    // Then nothing was kept either.
  }
}

/** Hands it over, once. */
export function takePicked(): PickedKey | undefined {
  try {
    const left: unknown = JSON.parse(sessionStorage.getItem(scoped(PLACE)) ?? 'null');
    sessionStorage.removeItem(scoped(PLACE));
    return isPicked(left) ? left : undefined;
  } catch {
    return undefined;
  }
}
