import { useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import type { KeyInfoMap } from '@zercade-dev/narn-shared';
import { toast } from '@/lib/toast';
import { markFirst, startsUnmarked } from '../lib/mark-first.js';
import { applyProviderTo, targetOfKey } from '../lib/provider-choice.js';
import {
  enableProvider,
  markProviderChecked,
  providerCheckedThisLoad,
  providerInstanceId,
  providerName,
  resetProviderChecks,
  runningKey,
  undecidedProviders,
  usableFreeKeys,
  type LinkedKeys,
} from '../lib/simple-provider.js';
import { getErrorMessage } from '../lib/utils.js';
import { useGuideStore } from '../stores/guide-store.js';
import { loadLinkedKeys, useModuleNamesStore } from '../stores/module-names-store.js';
import { useProjectStore } from '../stores/project-store.js';
import { useVaultStore } from '../stores/vault-store.js';
import { useLinkedKeys } from './use-linked-keys.js';

/** Choices already told "no key yet, Freeway translates meanwhile" in this tab. */
const waitingNoticeShown = new Set<string>();

/** Stands after a provider that can only be enabled once its key has a mark. */
const NEEDS_MARK = '?';

/** For tests: forget which notices were shown and which providers were checked (a page load). */
export function resetProviderNotices(): void {
  waitingNoticeShown.clear();
  resetProviderChecks();
}

/**
 * The setup done on the person's behalf wherever the Global Config and Routing
 * tabs are hidden. It runs for as long as `enabled` (Simple mode, or a guided
 * first run restarted in Advanced), whether or not the guide is on screen: a
 * key added from "Provider keys" after skipping the guide counts too. Every
 * part waits for an unlocked vault that holds the key (enabling a provider is
 * refused without one), so the order of choice and vault does not matter.
 *
 * 1. Enable the provider behind each usable key: the chosen provider's once
 *    its key is saved, else every free key present (Freeway translates until
 *    then). Each provider is enabled once ever (remembered in the guide
 *    store), and one the person has switched off stays off, with a notice.
 * 2. Finish each choice made before its key was saved (`pendingProviders`:
 *    `chooseProvider`'s `needs-key`, or a project created meanwhile): point
 *    each target at its provider. A target is forgotten once written, once
 *    its routing turns out to be custom (it says so), or quietly when the
 *    project is gone. Routing changed since the choice (in Advanced, or
 *    another tab) is kept and the person is told, like custom routing; one
 *    whose routing could not be read is kept for later.
 *    A choice written now is announced, since it lands long after the click.
 * 3. Never drop an explicit choice. A free key saved while the chosen
 *    provider's key is missing only gets a notice: Freeway translates until
 *    the person saves that key or chooses Freeway on the provider card.
 */
/**
 * The base modules to enable for the keys in the vault: the chosen provider's
 * once its key is saved (else every free provider with a key), plus pending
 * choices whose key has arrived. A billed key is never enabled unless its owner
 * chose the provider: other runs could then spend money with it. A key that Freeway only
 * uses through another instance doesn't count, since the default one doesn't run on it. Without
 * `linkedKeys` nobody knows the keys, and nothing is enabled.
 */
export function providersWithKeys(
  keys: readonly string[],
  keyInfo: KeyInfoMap,
  simpleProvider: string | null,
  pendingProviders: Readonly<Record<string, string>>,
  linkedKeys: LinkedKeys | undefined,
): string[] {
  if (!linkedKeys) return [];
  const withKey = (id: string) => {
    const key = runningKey(id, linkedKeys, keys);
    return key !== undefined && keys.includes(key);
  };
  const ownKeySaved = simpleProvider !== null && withKey(simpleProvider);
  const bases = [
    ...(simpleProvider && ownKeySaved
      ? [simpleProvider]
      : usableFreeKeys(keys, keyInfo, linkedKeys)
          .filter(({ base, moduleId }) => moduleId === providerInstanceId(base))
          .map((p) => p.base)),
    ...Object.values(pendingProviders).filter(withKey),
  ].map((id) => id.split(':')[0]);
  return [...new Set(bases)];
}

/** The key that this provider would be switched on with, if it needs its mark before that. */
function keyWithoutMark(base: string): string | undefined {
  const { linkedKeys } = useModuleNamesStore.getState();
  const key = runningKey(base, linkedKeys, useVaultStore.getState().keys);
  return startsUnmarked(base, key) ? key : undefined;
}

/**
 * Asks for the marks of their keys, one after the other. By itself that happens only once
 * for each provider, and the provider card goes on asking. Whoever leaves for the vault
 * page would not see the next question, so it isn't asked then.
 */
async function askForMarks(
  bases: readonly string[],
  { isByItself }: { isByItself: boolean },
): Promise<void> {
  const left = { forVault: false };
  for (const base of bases) {
    const key = keyWithoutMark(base);
    const id = providerInstanceId(base);
    const { askedForMark, noteAskedForMark } = useGuideStore.getState();
    if (key === undefined || (isByItself && askedForMark.includes(id))) continue;
    noteAskedForMark(id);
    await markFirst(key, {
      wantedFor: 'freeway',
      goesOn: isByItself,
      onLeave: () => (left.forVault = true),
    });
    if (left.forVault) return;
  }
}

/**
 * Enable one provider and record the outcome: marked when on; when the person
 * switched it off themselves it stays off, and they are told once.
 */
async function enableOne(base: string, t: TFunction<'guide-tour'>): Promise<void> {
  const instance = providerInstanceId(base);
  try {
    const { unlocked, keys } = useVaultStore.getState();
    const id = await enableProvider(base, unlocked ? keys : undefined);
    const guide = useGuideStore.getState();
    if (id !== null) {
      guide.markProviderEnabled(id);
      return;
    }
    guide.markStayedOff(instance);
    if (guide.switchedOffNoticed.includes(instance)) return;
    guide.markSwitchedOffNoticed(instance);
    toast.warning(t('providerChoice.switchedOff', { provider: providerName(base) }));
  } catch (err) {
    useGuideStore.getState().markStayedOff(instance);
    toast.error(
      t('providerChoice.failed', { provider: providerName(base), message: getErrorMessage(err) }),
    );
    throw err;
  }
}

/** Asks about the ones that would be switched on, and leaves the others as they are. */
async function setUpUnmarked(bases: readonly string[], t: TFunction<'guide-tour'>): Promise<void> {
  // Without an answer nothing happens. The next page load looks again.
  const undecided = await undecidedProviders(bases).catch(() => undefined);
  if (!undecided) return;
  for (const base of bases) {
    if (undecided.includes(base) || providerCheckedThisLoad(base)) continue;
    markProviderChecked(base);
    void enableOne(base, t).catch(() => {});
  }
  await askForMarks(undecided, { isByItself: true });
}

/**
 * Enable now every provider the vault has a key for (see `providersWithKeys`),
 * for a retry after a run found nothing able to translate. Resolves when done.
 */
export async function enableProvidersWithKeys(t: TFunction<'guide-tour'>): Promise<void> {
  if (!useVaultStore.getState().unlocked) return;
  const { simpleProvider, pendingProviders } = useGuideStore.getState();
  // Without them nothing is enabled below, and the retry says again what is missing.
  await loadLinkedKeys().catch(() => {});
  const { linkedKeys } = useModuleNamesStore.getState();
  const find = () => {
    const { keys, keyInfo } = useVaultStore.getState();
    return providersWithKeys(keys, keyInfo, simpleProvider, pendingProviders, linkedKeys);
  };
  const unmarked = find().filter((base) => keyWithoutMark(base) !== undefined);
  // Without an answer it could be any of them.
  const undecided =
    unmarked.length > 0 ? await undecidedProviders(unmarked).catch(() => unmarked) : [];
  await askForMarks(undecided, { isByItself: false });
  // One that turned out to be billed isn't among them any more.
  const bases = find().filter(
    (base) => !undecided.includes(base) || keyWithoutMark(base) === undefined,
  );
  await Promise.allSettled(bases.map((base) => enableOne(base, t)));
}

export function useProviderSetup(enabled: boolean): void {
  const { t } = useTranslation('guide-tour');
  const unlocked = useVaultStore((s) => s.unlocked);
  const keys = useVaultStore((s) => s.keys);
  const keyInfo = useVaultStore((s) => s.keyInfo);
  const simpleProvider = useGuideStore((s) => s.simpleProvider);
  const enabledProviders = useGuideStore((s) => s.enabledProviders);
  const pendingProviders = useGuideStore((s) => s.pendingProviders);
  const linkedKeys = useLinkedKeys();
  const freewayChoices = useModuleNamesStore((s) => s.freewayChoices);
  const ready = enabled && unlocked && linkedKeys !== undefined;

  const ownKey = simpleProvider ? runningKey(simpleProvider, linkedKeys, keys) : undefined;
  const ownKeySaved = ownKey !== undefined && keys.includes(ownKey);

  // Free keys the vault held when it was last looked at; null = not seen yet
  // (a reload, or the return from the cloud vault page).
  const freeKeysSeen = useRef<string[] | null>(null);
  useEffect(() => {
    if (!ready || !freewayChoices) return;
    const free = usableFreeKeys(keys, keyInfo, linkedKeys, freewayChoices).map((p) => p.key);
    const before = freeKeysSeen.current;
    freeKeysSeen.current = free;
    if (simpleProvider === null || ownKeySaved) return;
    const freeKeyArrived =
      before === null ? free.length > 0 : free.some((k) => !before.includes(k));
    if (!freeKeyArrived || waitingNoticeShown.has(simpleProvider)) return;
    waitingNoticeShown.add(simpleProvider);
    toast.warning(t('providerChoice.waitingForKey', { provider: providerName(simpleProvider) }));
  }, [ready, keys, keyInfo, linkedKeys, freewayChoices, simpleProvider, ownKeySaved, t]);

  // Every provider with a usable key, enabled or not: the server's config is
  // the truth (it can be reset or restored), so each is checked once per page
  // load. `enableProvider` leaves one the person switched off alone.
  const toEnable = useMemo(
    () =>
      ready
        ? providersWithKeys(keys, keyInfo, simpleProvider, pendingProviders, linkedKeys)
            .map((base) => (keyWithoutMark(base) === undefined ? base : base + NEEDS_MARK))
            .join(',')
        : '',
    [ready, keys, keyInfo, simpleProvider, pendingProviders, linkedKeys],
  );

  // One attempt per provider per page load, so a failure cannot loop.
  useEffect(() => {
    const unmarked: string[] = [];
    for (const entry of toEnable ? toEnable.split(',') : []) {
      const base = entry.replace(NEEDS_MARK, '');
      if (base !== entry) {
        // Once it has one, it comes back here without the note and is enabled.
        unmarked.push(base);
        continue;
      }
      // Checked already in this page load (here, or by a provider choice).
      if (providerCheckedThisLoad(base)) continue;
      markProviderChecked(base);
      void enableOne(base, t).catch(() => {});
    }
    if (unmarked.length > 0) void setUpUnmarked(unmarked, t);
  }, [toEnable, t]);

  // Pending targets whose provider is enabled now, as "target=module" lines.
  const applicable = useMemo(
    () =>
      ready
        ? Object.entries(pendingProviders)
            .filter(([, moduleId]) => enabledProviders.includes(moduleId))
            .map(([target, moduleId]) => `${target}=${moduleId}`)
            .join('\n')
        : '',
    [ready, pendingProviders, enabledProviders],
  );
  // One attempt per target and provider per mount, so a failure cannot loop.
  const ruleAttempted = useRef(new Set<string>());
  useEffect(() => {
    for (const line of applicable ? applicable.split('\n') : []) {
      if (ruleAttempted.current.has(line)) continue;
      ruleAttempted.current.add(line);
      const at = line.indexOf('=');
      const target = line.slice(0, at);
      const moduleId = line.slice(at + 1);
      const routedFrom = useGuideStore.getState().pendingRoutedFrom?.[target];
      void applyProviderTo(targetOfKey(target), moduleId, routedFrom)
        .then((result) => {
          // Not read (a collaborator document that failed to load): kept for later.
          if (result.status === 'unavailable') return;
          const guide = useGuideStore.getState();
          // Only the choice this attempt was for: a newer one stays pending.
          if (guide.pendingProviders[target] === moduleId) guide.setPendingProvider(target, null);
          // Custom routing, or routing changed since the choice: kept, and said so.
          if (result.status === 'routing-kept' || result.status === 'superseded') {
            toast.info(t('providerChoice.existingRouting'));
          }
          if (result.status === 'applied') {
            // Written later than it was chosen, so the person is told it happened.
            const provider = providerName(moduleId);
            const project =
              useProjectStore.getState().projects.find((p) => p.id === target)?.name ?? target;
            toast.success(
              target === 'collab'
                ? t('providerChoice.appliedCollab', { provider })
                : t('providerChoice.applied', { provider, project }),
            );
          }
        })
        .catch((err: unknown) => {
          toast.error(
            t('providerChoice.failed', {
              provider: providerName(moduleId),
              message: getErrorMessage(err),
            }),
          );
        });
    }
  }, [applicable, t]);
}
