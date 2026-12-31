import { useEffect, useState } from 'react';
import { loadLinkedKeys, useModuleNamesStore } from '../stores/module-names-store.js';
import { useVaultStore } from '../stores/vault-store.js';

const TRY_AGAIN_MS = 5_000;

/**
 * Which instance names which key, for whatever says something about the key of an
 * instance. It loads them itself, since the screens that read the module list
 * anyway aren't there in Simple mode. `undefined` means that nobody knows yet, and
 * not that no instance names one.
 */
export function useLinkedKeys(): Readonly<Record<string, string>> | undefined {
  const linkedKeys = useModuleNamesStore((s) => s.linkedKeys);
  const credentialVersion = useVaultStore((s) => s.credentialVersion);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let isGone = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    loadLinkedKeys().catch(() => {
      if (!isGone) timer = setTimeout(() => setAttempt((n) => n + 1), TRY_AGAIN_MS);
    });
    return () => {
      isGone = true;
      clearTimeout(timer);
    };
  }, [credentialVersion, attempt]);
  return linkedKeys;
}
