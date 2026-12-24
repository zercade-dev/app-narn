import type { Project, ProjectRole } from '@zercade-dev/narn-shared';
import { redactModuleConfigSecrets } from './module-config-secrets.js';

/**
 * A project as somebody with this role may read it, without any credential an
 * old row can still hold. The runs of collaborators use their own providers and
 * rules, so the owner's prompts and model settings are left out for them. Which
 * modules are off stays, because the app shows those as switched off.
 */
export function readableProject(project: Project, role: ProjectRole): Project {
  if (role === 'owner') return redactModuleConfigSecrets(project);
  return {
    ...project,
    routingRules: [],
    routingRuleGroups: undefined,
    activeRoutingRuleGroupId: undefined,
    moduleConfigs: withoutSettings(project.moduleConfigs),
  };
}

/** Which modules a project uses, without how they are set up. */
export function withoutSettings(
  // A project restored from an old backup can lack them.
  moduleConfigs: Project['moduleConfigs'] | undefined,
): Project['moduleConfigs'] {
  return Object.fromEntries(
    Object.entries(moduleConfigs ?? {}).map(([id, entry]) => [id, { ...entry, config: {} }]),
  );
}
