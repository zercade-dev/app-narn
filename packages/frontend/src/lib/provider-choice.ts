/**
 * Choosing who translates in Simple mode: NARN Freeway, or one provider of the
 * person's own. The one write path shared by the project's provider card and
 * the guide's "Use my own provider" sheet, so the two cannot drift. No new
 * server routes: it writes what Global Config and the Routing tab's simple
 * selector write.
 */
import {
  FREEWAY_MODULE_ID,
  type RoutingRule,
  type RoutingRuleGroup,
} from '@zercade-dev/narn-shared';
import { markFirst, startsUnmarked } from './mark-first.js';
import {
  effectiveRoutingGroups,
  isSimpleRouting,
  simpleRuleModuleId,
  withSimpleRule,
  type RoutingDoc,
} from './routing-mode.js';
import {
  applySimpleRule,
  enableProvider,
  providerInstanceId,
  markProviderChecked,
  runningKey,
  undecidedProviders,
} from './simple-provider.js';
import { useCollabRoutingStore } from '../stores/collab-routing-store.js';
import { useGuideStore } from '../stores/guide-store.js';
import { loadOnlyLinks, useModuleNamesStore } from '../stores/module-names-store.js';
import { accessFor, useProjectStore } from '../stores/project-store.js';
import { useVaultStore } from '../stores/vault-store.js';

/** Whose routing the choice is written to. */
export type ProviderTarget =
  | { kind: 'project'; projectId: string }
  /** The collaborator's own routing, used in every project shared with them. */
  | { kind: 'collab' };

/** Who translates, read from a routing document. */
export type EffectiveProvider =
  | { kind: 'freeway' }
  | { kind: 'own'; moduleId: string }
  /** Routing built in Advanced that one choice cannot describe. */
  | { kind: 'custom' };

export type ProviderChoiceResult =
  /** The routing now sends everything to `moduleId`. */
  | { status: 'applied'; moduleId: string }
  /**
   * Remembered, and applied by `useProviderSetup` once `vaultKey` is saved in
   * an unlocked vault (enabling a provider is refused without its key).
   */
  | { status: 'needs-key'; vaultKey: string | undefined }
  /** Its key needs a mark first, and nobody chose one: nothing written. They were asked for it. */
  | { status: 'needs-mark' }
  /** The provider is switched off in Advanced (Global Config): nothing written. */
  | { status: 'switched-off' }
  /** The routing is custom (built in Advanced): never overwritten, nothing written. */
  | { status: 'routing-kept' }
  /**
   * The routing could not be read (a collaborator document that failed to
   * load) or is not the person's: nothing written. Not a decision, so a
   * pending choice is kept and retried.
   */
  | { status: 'unavailable' }
  /** The project no longer exists: nothing to write to. */
  | { status: 'gone' }
  /**
   * A pending choice whose target was routed elsewhere since it was stored
   * (changed in Advanced, or in another tab): that later change stands.
   */
  | { status: 'superseded' };

/** A routing document's groups and active group: one saved before groups existed has only `rules`. */
export function routingDocOf(
  rules: RoutingRule[] | undefined,
  groups: RoutingRuleGroup[] | undefined,
  activeGroupId?: string | null,
): RoutingDoc {
  const all =
    groups && groups.length > 0
      ? groups
      : [{ id: 'default-group', name: 'Default Group', rules: rules ?? [] }];
  const active = all.find((g) => g.id === activeGroupId) ?? all[0];
  return { groups: all, activeGroupId: active?.id ?? 'default-group' };
}

/**
 * The groups that decide who translates (see `effectiveRoutingGroups`): rules
 * Simple set aside do not count.
 */
export function routingGroupsOf(
  rules: RoutingRule[] | undefined,
  groups: RoutingRuleGroup[] | undefined,
  activeGroupId?: string | null,
): RoutingRuleGroup[] {
  const doc = routingDocOf(rules, groups, activeGroupId);
  return effectiveRoutingGroups(doc.groups, doc.activeGroupId);
}

export function effectiveProviderOf(groups: RoutingRuleGroup[]): EffectiveProvider {
  if (!isSimpleRouting(groups)) return { kind: 'custom' };
  const moduleId = simpleRuleModuleId(groups);
  if (moduleId === null || moduleId === FREEWAY_MODULE_ID) return { kind: 'freeway' };
  return { kind: 'own', moduleId };
}

/** What a routing document sends work to, as one string: `freeway`, a module id, or `custom`. */
export function routedModuleOf(groups: RoutingRuleGroup[]): string {
  const provider = effectiveProviderOf(groups);
  return provider.kind === 'own' ? provider.moduleId : provider.kind;
}

/**
 * What the target is routed to right now, from what is already loaded (no
 * request); undefined when that is not known (a collaborator document not
 * read yet, a project not listed).
 */
export function routedModuleNow(target: ProviderTarget): string | undefined {
  if (target.kind === 'collab') {
    const { doc, state } = useCollabRoutingStore.getState();
    return state === 'loaded' && doc
      ? routedModuleOf(
          routingGroupsOf(doc.routingRules, doc.routingRuleGroups, doc.activeRoutingRuleGroupId),
        )
      : undefined;
  }
  const project = useProjectStore.getState().projects.find((p) => p.id === target.projectId);
  return project
    ? routedModuleOf(
        routingGroupsOf(
          project.routingRules,
          project.routingRuleGroups,
          project.activeRoutingRuleGroupId,
        ),
      )
    : undefined;
}

/**
 * The target's routing as it is now. A collaborator's document is always
 * re-read first: the Routing tab saves it through its own copy, so the cached
 * one may be stale, and judging "simple or custom" on a stale copy could
 * overwrite routing built in Advanced.
 */
async function currentDoc(target: ProviderTarget): Promise<RoutingDoc | 'unavailable' | 'gone'> {
  if (target.kind === 'collab') {
    const store = useCollabRoutingStore.getState();
    await store.load(true);
    const { doc, state } = useCollabRoutingStore.getState();
    // Never write over a document that was not read: it would replace the saved one.
    if (state !== 'loaded' || !doc) return 'unavailable';
    return routingDocOf(doc.routingRules, doc.routingRuleGroups, doc.activeRoutingRuleGroupId);
  }
  const projects = useProjectStore.getState();
  const project = projects.projects.find((p) => p.id === target.projectId);
  // Not listed yet is not deleted: only a loaded list can say it is gone.
  if (!project) return projects.loaded ? 'gone' : 'unavailable';
  if (accessFor(projects, project.id).role !== 'owner') return 'unavailable';
  return routingDocOf(
    project.routingRules,
    project.routingRuleGroups,
    project.activeRoutingRuleGroupId,
  );
}

/** The key of a target in `pendingProviders`. */
export const targetKey = (target: ProviderTarget): string =>
  target.kind === 'collab' ? 'collab' : target.projectId;

export function targetOfKey(key: string): ProviderTarget {
  return key === 'collab' ? { kind: 'collab' } : { kind: 'project', projectId: key };
}

/**
 * Point the target's routing at `moduleId` with one catch-all rule, unless the
 * routing is custom (built in Advanced), which is never overwritten.
 * `routedFrom` (a pending choice's) is what the target was routed to when the
 * choice was made: routing changed since then is left as it is.
 */
export async function applyProviderTo(
  target: ProviderTarget,
  moduleId: string,
  routedFrom?: string,
): Promise<ProviderChoiceResult> {
  const doc = await currentDoc(target);
  if (doc === 'unavailable' || doc === 'gone') return { status: doc };
  const groups = effectiveRoutingGroups(doc.groups, doc.activeGroupId);
  if (routedFrom !== undefined && routedModuleOf(groups) !== routedFrom) {
    return { status: 'superseded' };
  }
  if (!isSimpleRouting(groups)) return { status: 'routing-kept' };
  // Written to the group that applies; rules Simple set aside stay as they are.
  const next = withSimpleRule(doc, moduleId);
  if (target.kind === 'collab') {
    await useCollabRoutingStore.getState().save(next);
  } else {
    if (doc.groups.length > 1) await applySimpleRule(target.projectId, moduleId, next);
    else await applySimpleRule(target.projectId, moduleId);
    await useProjectStore.getState().fetchProjects();
  }
  return { status: 'applied', moduleId };
}

/**
 * Choose who translates: `base` (a base module id such as `anthropic`), or
 * `null` for NARN Freeway. Applies to `target` (none before a project exists)
 * and is remembered for the projects the person creates next.
 *
 * An own provider whose key is not in an unlocked vault yet is remembered with
 * its target and applied once the key is saved (`needs-key`). One switched off
 * in Advanced is left off (`switched-off`), and the earlier choice stays.
 */
export async function chooseProvider(
  base: string | null,
  target: ProviderTarget | null,
): Promise<ProviderChoiceResult> {
  const guide = useGuideStore.getState();
  if (base === null) {
    guide.setSimpleProvider(null);
    if (target) guide.setPendingProvider(targetKey(target), null);
    return target
      ? applyProviderTo(target, FREEWAY_MODULE_ID)
      : { status: 'applied', moduleId: FREEWAY_MODULE_ID };
  }

  await loadOnlyLinks();
  const { unlocked, keys } = useVaultStore.getState();
  const vaultKey = runningKey(base, useModuleNamesStore.getState().linkedKeys, keys);
  if (vaultKey !== undefined && !(unlocked && keys.includes(vaultKey))) {
    guide.setSimpleProvider(providerInstanceId(base));
    if (target) {
      guide.setPendingProvider(
        targetKey(target),
        providerInstanceId(base),
        routedModuleNow(target),
      );
    }
    return { status: 'needs-key', vaultKey };
  }

  // One that somebody switched off stays off, whatever its key is.
  const isStarted = vaultKey !== undefined && startsUnmarked(base, vaultKey);
  if (isStarted && (await undecidedProviders([base])).length > 0) {
    guide.noteAskedForMark(providerInstanceId(base));
    if (!(await markFirst(vaultKey, { wantedFor: 'freeway' }))) return { status: 'needs-mark' };
  }

  markProviderChecked(base);
  let moduleId: string | null = null;
  try {
    moduleId = await enableProvider(base, unlocked ? keys : undefined);
  } finally {
    if (moduleId === null) guide.markStayedOff(providerInstanceId(base));
  }
  if (moduleId === null) return { status: 'switched-off' };
  // Marked before it is chosen, so `useProviderSetup` never sees the choice
  // without the mark and enables it a second time.
  guide.markProviderEnabled(moduleId);
  guide.setSimpleProvider(moduleId);
  if (target) guide.setPendingProvider(targetKey(target), null);
  return target ? applyProviderTo(target, moduleId) : { status: 'applied', moduleId };
}
