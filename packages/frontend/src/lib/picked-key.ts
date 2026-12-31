/**
 * A key that somebody picked for an instance in the web version and that still needs its
 * mark. The page of the vault, where that is chosen, is outside of the app, so this waits
 * in the tab until they are back.
 */
const PLACE = 'narn-picked-key';

export interface PickedKey {
  instanceId: string;
  vaultKey: string;
  /** The key that the instance named then. With another one by now the pick is out of date. */
  before?: string;
}

export function keepPicked(picked: PickedKey): void {
  try {
    sessionStorage.setItem(PLACE, JSON.stringify(picked));
  } catch {
    // Then they pick it once more, and it has its mark.
  }
}

const isPicked = (left: unknown): left is PickedKey => {
  const { instanceId, vaultKey, before } = (left ?? {}) as Record<string, unknown>;
  return (
    typeof instanceId === 'string' &&
    typeof vaultKey === 'string' &&
    ['string', 'undefined'].includes(typeof before)
  );
};

/** Hands it over, once. */
export function takePicked(): PickedKey | undefined {
  try {
    const left: unknown = JSON.parse(sessionStorage.getItem(PLACE) ?? 'null');
    sessionStorage.removeItem(PLACE);
    return isPicked(left) ? left : undefined;
  } catch {
    return undefined;
  }
}
