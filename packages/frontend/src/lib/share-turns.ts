/** Tabs take turns with a key, because each renewal replaces the token they all use. */
export function inTurn<T>(keyId: string, work: () => Promise<T>): Promise<T> {
  const locks = globalThis.navigator?.locks;
  return locks ? locks.request(`narn-share-${keyId}`, work) : work();
}
