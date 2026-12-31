import type { TFunction } from 'i18next';
import { buildModuleInstanceId, DEFAULT_INSTANCE_SLUG } from '@zercade-dev/narn-shared';
import { apiRequest } from '../../hooks/use-api.js';
import { resolveDefaultReasoningEffort } from '../../lib/default-reasoning-effort.js';
import { defaultKeyNow, type KeyInstance } from '../../lib/key-names.js';
import { keyOfModule } from '../../lib/provider-keys.js';
import { toast } from '@/lib/toast';
import { createInstanceAndEnable } from './AddInstanceForm.js';
import { promptMissingCredential } from './credential-prompt.js';

/** What `GET /api/modules` says about a module or an instance of one. */
export interface ModuleOption extends KeyInstance {
  name: string;
  requiredEnvVars: string[];
  /** Whether named instances may be created for this module (absent ⇒ true). */
  instanceable?: boolean;
}

/**
 * Switches a module on in the whole workspace, with the settings it had, and
 * asks for the key it runs on if that is missing. A provider that has instances is switched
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
  keysKnown,
  unlocked,
  onEditVaultKey,
}: Readonly<{
  t: TFunction<'config'>;
  moduleId: string;
  modules: readonly ModuleOption[];
  existingKeys: readonly string[];
  /** Whether `existingKeys` are all there are. Nobody knows with a locked vault. */
  keysKnown: boolean;
  unlocked: boolean;
  onEditVaultKey: (key: string) => void;
}>): Promise<void> {
  const module = modules.find((m) => m.id === moduleId);
  const base = modules.find((m) => m.id === (module?.baseModuleId ?? moduleId));
  const [defaultKey] = base?.requiredEnvVars ?? [];
  const askForMissingKey = (switchedOn: KeyInstance) => {
    if (defaultKey === undefined) return;
    const vaultKey = keyOfModule(switchedOn, defaultKey, existingKeys);
    promptMissingCredential(vaultKey, existingKeys, { unlocked, onEditVaultKey });
  };

  const needsFirstInstance =
    module !== undefined &&
    !module.baseModuleId &&
    module.instanceable !== false &&
    !modules.some((m) => m.baseModuleId === module.id);
  if (needsFirstInstance) {
    const vaultKey =
      defaultKey !== undefined && keysKnown
        ? defaultKeyNow({ id: module.id, name: module.name, vaultKey: defaultKey }, existingKeys)
        : undefined;
    const isDone = await createInstanceAndEnable({
      t,
      baseModule: module,
      slug: DEFAULT_INSTANCE_SLUG,
      displayName: module.name,
      vaultKey,
    });
    const id = buildModuleInstanceId(module.id, DEFAULT_INSTANCE_SLUG);
    if (isDone) askForMissingKey({ id, linkedKey: vaultKey });
    return;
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
    askForMissingKey(module ?? { id: moduleId });
  } catch (err) {
    toast.error((err as Error).message);
  }
}
