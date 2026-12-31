/**
 * Opens the fields of `vaultKey`, which a module needs that was just switched on,
 * if it isn't among `presentKeys`. Only with an unlocked vault: a locked one can't
 * take a key yet, and the card of the module says so already.
 */
export function promptMissingCredential(
  vaultKey: string,
  presentKeys: readonly string[],
  options: Readonly<{ unlocked: boolean; onEditVaultKey: (key: string) => void }>,
): void {
  if (options.unlocked && !presentKeys.includes(vaultKey)) options.onEditVaultKey(vaultKey);
}
