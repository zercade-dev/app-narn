import { useEffect, useState } from 'react';
import type { FreewayStatusProvider } from '@zercade-dev/narn-shared';
import { isAiProviderKey, providerKeyFor } from '../lib/simple-provider.js';
import { useGuideStore } from '../stores/guide-store.js';
import { useModuleNamesStore } from '../stores/module-names-store.js';
import { useVaultStore } from '../stores/vault-store.js';
import { apiRequest } from './use-api.js';

interface FreewayStatusLike {
  buckets?: Array<{ moduleId?: string; state?: string }>;
  providers?: FreewayStatusProvider[];
}

export interface FreewayStatus {
  /**
   * At least one free-tier bucket has a credential and isn't disabled. Cooling
   * and exhausted ones count, because they refill.
   */
  usable: boolean;
  /** The answer is about the keys as they are now. False while it loads and when it can't be read. */
  loaded: boolean;
  /** The vault is locked, so nobody knows what Freeway could use. */
  locked: boolean;
  providers: FreewayStatusProvider[];
  /**
   * While no provider that can write is usable: the first one with a key that
   * Freeway leaves out. DeepL is never named and doesn't count as usable here,
   * since it can only translate. A provider or module that was switched off on
   * purpose isn't named either.
   */
  leftOut?: FreewayStatusProvider;
}

interface Answer extends Omit<FreewayStatus, 'loaded'> {
  /** What the keys and the modules were like when the server was asked. */
  setup: string;
}

const NOTHING_YET: FreewayStatus = { usable: false, loaded: false, locked: false, providers: [] };

const canWrite = (moduleId: string): boolean => {
  const key = providerKeyFor(moduleId);
  return key !== undefined && isAiProviderKey(key);
};

const saysWhy = ({ disabled, hasAnyKey, leftOut, moduleId }: FreewayStatusProvider): boolean =>
  !disabled &&
  hasAnyKey &&
  leftOut !== undefined &&
  leftOut !== 'locked' &&
  leftOut !== 'no-key' &&
  leftOut !== 'off' &&
  canWrite(moduleId);

/**
 * What NARN Freeway can use for this user right now. It is read again whenever a
 * key is saved or removed, when Freeway gets or loses a key of its own, when the
 * vault is unlocked or locked, and when the app has turned on a module by itself.
 * Until the new answer is there `loaded` is false and the rest stays as it was, so
 * that what a dialog has picked because of it doesn't jump.
 */
export function useFreewayStatus(options?: { enabled?: boolean }): FreewayStatus {
  const enabled = options?.enabled ?? true;
  const vault = useVaultStore((s) => `${s.credentialVersion}:${s.unlocked}`);
  // Simple mode turns on the module of a new key a moment after the key is there.
  const enabledProviders = useGuideStore((s) => s.enabledProviders.join(','));
  // The key of its own is linked a moment after it was saved, too.
  const freewayKeyVersion = useModuleNamesStore((s) => s.freewayKeyVersion);
  const setup = `${vault}:${enabledProviders}:${freewayKeyVersion}`;
  const [answer, setAnswer] = useState<Answer | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void apiRequest<FreewayStatusLike>('/freeway/status')
      .then((res) => {
        if (cancelled) return;
        const buckets = Array.isArray(res?.buckets) ? res.buckets : [];
        const providers = Array.isArray(res?.providers) ? res.providers : [];
        const serving = buckets.filter(
          (b) => b.state !== 'uncredentialed' && b.state !== 'disabled',
        );
        const usable = serving.length > 0;
        const writes = serving.some((b) => b.moduleId === undefined || canWrite(b.moduleId));
        const leftOut = writes ? undefined : providers.find(saysWhy);
        const locked = providers.some((p) => p.leftOut === 'locked');
        setAnswer((before) =>
          // A locked vault hides its keys. They are still the ones known before.
          locked && before !== null
            ? { ...before, locked, providers, setup }
            : { usable, locked, providers, setup, ...(leftOut && { leftOut }) },
        );
      })
      .catch(() => {
        /* Not critical: `loaded` stays false, and every caller has a way to go on without it. */
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, setup]);
  if (answer === null) return NOTHING_YET;
  const { setup: askedAbout, ...status } = answer;
  return { ...status, loaded: askedAbout === setup };
}
