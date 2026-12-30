import type { TFunction } from 'i18next';
import {
  DEFAULT_INSTANCE_SLUG,
  deriveInstanceCredentialKey,
  parseModuleInstanceId,
} from '@zercade-dev/narn-shared';
import { apiRequest } from '../../hooks/use-api.js';
import { resolveDefaultReasoningEffort } from '../../lib/default-reasoning-effort.js';
import { toast } from '@/lib/toast';
import { createInstanceAndEnable } from './AddInstanceForm.js';
import { promptFirstMissingCredential } from './credential-prompt.js';

/** What `GET /api/modules` says about a module or an instance of one. */
export interface ModuleOption {
  id: string;
  name: string;
  requiredEnvVars: string[];
  /** Whether named instances may be created for this module (absent ⇒ true). */
  instanceable?: boolean;
  /** Set for named module instances: the id of the base module they copy. */
  baseModuleId?: string;
}

/**
 * Switches a module on in the whole workspace, with the settings it had, and
 * asks for its key if that is missing. A provider that has instances is switched
 * on through one, because its own switch would turn it off in every project. So
 * without any instance it gets its first one, which starts with settings of its
 * own and not with those of the provider. Failures surface as toasts and never
 * throw.
 */
export async function enableModule({
  t,
  moduleId,
  modules,
  existingKeys,
  globalKeyIsEnough = false,
  unlocked,
  onEditVaultKey,
}: Readonly<{
  t: TFunction<'config'>;
  moduleId: string;
  modules: readonly ModuleOption[];
  existingKeys: readonly string[];
  /** Don't ask for a key of the instance's own while there is a global one. */
  globalKeyIsEnough?: boolean;
  unlocked: boolean;
  onEditVaultKey: (key: string) => void;
}>): Promise<void> {
  const module = modules.find((m) => m.id === moduleId);
  const base = modules.find((m) => m.id === (module?.baseModuleId ?? moduleId));
  const slug = parseModuleInstanceId(moduleId)?.slug ?? DEFAULT_INSTANCE_SLUG;
  const present = [...existingKeys];
  if (globalKeyIsEnough) {
    const globalKeys = (base?.requiredEnvVars ?? []).filter((key) => existingKeys.includes(key));
    present.push(...globalKeys.map((key) => deriveInstanceCredentialKey(key, slug)));
  }

  const needsFirstInstance =
    module !== undefined &&
    !module.baseModuleId &&
    module.instanceable !== false &&
    !modules.some((m) => m.baseModuleId === module.id);
  if (needsFirstInstance) {
    return createInstanceAndEnable({
      t,
      baseModule: module,
      slug: DEFAULT_INSTANCE_SLUG,
      displayName: module.name,
      unlocked,
      existingKeys: present,
      onEditVaultKey,
    });
  }

  try {
    const cfg = await apiRequest<{
      moduleConfigs?: Record<string, { config?: Record<string, unknown> }>;
    }>('/global-config');
    const config = { ...cfg.moduleConfigs?.[moduleId]?.config };
    // First enable: default reasoningEffort to 'disabled' when the resolved
    // model (any model already set on a leftover config, else the cheapest one
    // that will get auto-selected) supports an explicit disabled state and no
    // reasoningEffort is set yet. Leaves an already-set reasoningEffort (a
    // leftover from a prior enable) untouched.
    if (config.reasoningEffort === undefined) {
      const preferredModel = typeof config.model === 'string' ? config.model : undefined;
      const reasoningEffort = await resolveDefaultReasoningEffort(moduleId, preferredModel);
      if (reasoningEffort) config.reasoningEffort = reasoningEffort;
    }
    // `active` is a switch of its own on the module's card. With only one of
    // the two the module would still be off.
    await apiRequest(`/global-config/${moduleId}`, {
      method: 'PUT',
      body: JSON.stringify({ enabled: true, active: true, config }),
    });
    promptFirstMissingCredential(module?.requiredEnvVars ?? [], present, {
      unlocked,
      onEditVaultKey,
    });
  } catch (err) {
    toast.error((err as Error).message);
  }
}
