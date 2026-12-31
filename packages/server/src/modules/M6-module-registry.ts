/**
 * M6 — ModuleRegistry
 *
 * Holds the translation modules registered at startup from the static index
 * (`module-index.ts` via `loadStatic()`). There is deliberately no dynamic /
 * filesystem discovery of third-party modules: every module is first-party
 * code compiled into the workspace, which keeps the single-user server free
 * of a plugin attack surface. The `sandboxed` manifest field is inert
 * metadata retained for manifest.json compatibility.
 */

import type {
  CredentialProvider,
  GlobalConfig,
  InstanceKey,
  ModuleInstance,
  ModuleManifest,
  TranslationModule,
  ModuleCapability,
  CostTier,
  ProviderType,
  KeyTier,
} from '@zercade-dev/narn-shared';
import {
  instanceKey,
  isModuleInstanceId,
  DEFAULT_REQUEST_TIMEOUT_MS,
  DEFAULT_MAX_OUTPUT_TOKENS,
  coerceBoolean,
  validateBaseURL,
  freeTierProvider,
  tierOfKey,
} from '@zercade-dev/narn-shared';
import { resolveEffectiveModuleConfig } from './M19-global-config-store.js';
import { credentialStore } from './M16-credential-store.js';
import { logger } from './M15-console-logger.js';
import { copilotClientPool } from './copilot-client-pool.js';
import { COPILOT_MODULE_ID, normalizeCopilotConfig } from '../utils/copilot-config.js';
import { getGlobalConfigStore } from '../storage/registry.js';
import { getCurrentTenant } from '../storage/pg/tenant-context.js';

/**
 * Tenant whose instance keyspace we read/write when no ambient tenant is set.
 * Mirrors the rest of the storage layer: the single-user local app (and the
 * unit-test harness) runs as the `'local'` tenant, so an un-scoped call lands
 * in that tenant's keyspace rather than a shared global one.
 */
const LOCAL_TENANT = 'local';

/**
 * The generic-ai module id. Handled outside {@link CHAT_PROVIDER_BY_MODULE} by
 * {@link ModuleRegistry.resolveChatTarget} since its provider/baseURL are
 * config-driven, not fixed.
 */
const GENERIC_AI_MODULE_ID = 'generic-ai';

/**
 * Default `log` sink handed to copilot module instances. Routes copilot's
 * structured log lines through the M15 logger (which applies M16's
 * `sanitizeLogObject` redaction), instead of copilot's bare `console.*`
 * fallback that would bypass it.
 */
const copilotLog = (
  level: 'info' | 'warn' | 'error',
  message: string,
  metadata?: Record<string, unknown>,
): void => logger.log(level, message, metadata);

export interface LoadedModule {
  manifest: ModuleManifest;
  instance: TranslationModule;
  /** Factory stored so the module can be re-created with per-project config overrides. */
  factory: (config: unknown) => TranslationModule;
}

/**
 * Base module ids that can back a raw (non-translation) chat completion, mapped
 * to the AI-SDK provider used by {@link createModelForProvider}. Anything not in
 * this map and not {@link GENERIC_AI_MODULE_ID} — the classical MT / QA /
 * SDK-bound modules (deepl, pseudo, copilot) and unknown ids — is unsupported
 * for chat and rejected by {@link ModuleRegistry.resolveChatTarget}.
 *
 * generic-ai is deliberately NOT in this static map: unlike the fixed cloud
 * providers, its provider/baseURL depend on runtime config (`format`,
 * `baseURL`), so {@link ModuleRegistry.resolveChatTarget} resolves it via a
 * dedicated branch instead of a table lookup.
 */
const CHAT_PROVIDER_BY_MODULE: Record<string, ProviderType> = {
  anthropic: 'anthropic',
  openai: 'openai',
  google: 'google',
  deepseek: 'deepseek',
  openrouter: 'openrouter',
  groq: 'groq',
};

/**
 * Thrown by {@link ModuleRegistry.resolveChatTarget} when the given id is
 * unknown, resolves to no base module, or maps to a module that cannot back a
 * raw chat call (deepl, pseudo, copilot). Carries HTTP 400.
 */
export class UnsupportedChatModuleError extends Error {
  readonly statusCode = 400;
  constructor(id: string) {
    super(`Module "${id}" does not support chat`);
    this.name = 'UnsupportedChatModuleError';
  }
}

/**
 * Tri-state credential availability: `vault-locked` means a vault file exists
 * but the session has not unlocked it (the keys may well be inside);
 * `missing` means the vault is unlocked (or absent) and keys are genuinely
 * not set.
 */
export type CredentialStatus = 'ok' | 'vault-locked' | 'missing';

export interface ModuleMetadata {
  id: string;
  name: string;
  version: string;
  capabilities: ModuleCapability[];
  costTier: CostTier;
  configSchema: Record<string, unknown>;
  requiredEnvVars: string[];
  /** True when the module instance implements `judgeTranslations` (AI review). */
  supportsJudge: boolean;
  /** True when the module instance implements `retryWithFeedback` (AI-capable: reads context; every LLM module). */
  supportsAiRetranslate: boolean;
  /** Kept for compatibility; equivalent to `credentialStatus === 'ok'`. */
  credentialsAvailable: boolean;
  credentialStatus: CredentialStatus;
  /** The keys actually missing. Populated only when `credentialStatus === 'missing'`. */
  missingKeys: string[];
  /** The vault key this module runs on now. Absent without one. */
  vaultKey?: string;
  /** Whether that is an instance's own key. A provider itself always has 'global'. */
  keySource?: 'own' | 'global';
  /** The key an instance names, also if it isn't there. Absent if it names none. */
  linkedKey?: string;
  /** Set for an instance that NARN made itself, to hold the key only Freeway uses. */
  madeFor?: ModuleInstance['madeFor'];
  /** Free tier or billed, as far as it is known. */
  keyTier?: KeyTier;
  /** Set for named module instances: the id of the base module they copy. */
  baseModuleId?: string;
  /**
   * Whether named instances may be created for this module. Mirrors the
   * manifest's `instanceable` (absent ⇒ true). Always `false` for instance
   * entries (instances of instances are not allowed).
   */
  instanceable: boolean;
  /**
   * Global-config availability gate for this id (base module or instance):
   * `resolveEffectiveModuleConfig(id, global, undefined).enabled`. Defaults
   * `false` when the global config is not supplied to the metadata builder.
   */
  enabled: boolean;
  /**
   * Global-config on/off toggle for this id:
   * `resolveEffectiveModuleConfig(id, global, undefined).active`. Defaults
   * `true` when the global config is not supplied to the metadata builder.
   */
  active: boolean;
}

export interface StaticModuleEntry {
  manifest: ModuleManifest;
  factory: (config: unknown) => TranslationModule;
}

/** One of a module's `requiredEnvVars`, and what an instance has instead of it. */
interface VaultKeyNames {
  baseKey: string;
  own: InstanceKey | undefined;
}

/** What the key is called for whoever adds it. */
const shownKeyName = ({ baseKey, own }: VaultKeyNames): string => own?.vaultKey ?? baseKey;

interface ModuleKey {
  vaultKey: string;
  keySource: 'own' | 'global';
  value: string;
}

/**
 * The key a module runs on: the one its instance names and no other, or without
 * such a name the instance's own one, else the base one. What a run is handed,
 * what is reported as available, what is said about the key and whose used quota
 * Freeway asks for all come from here. Nobody may look for the base key again
 * when nothing was found: it could be billed.
 */
export function findModuleKey(
  baseKey: string,
  own: InstanceKey | undefined,
  lookup: (vaultKey: string) => string | undefined,
): ModuleKey | undefined {
  const names = own ? [own.vaultKey] : [];
  if (!own?.only) names.push(baseKey);
  for (const vaultKey of names) {
    const value = lookup(vaultKey);
    if (value === undefined) continue;
    return { vaultKey, keySource: vaultKey === baseKey ? 'global' : 'own', value };
  }
  return undefined;
}

/** The key that has to be there for a module for which {@link findModuleKey} finds none. */
export function neededModuleKey(baseKey: string, own: InstanceKey | undefined): string {
  return own?.only ? own.vaultKey : baseKey;
}

export class ModuleRegistry {
  private readonly modules = new Map<string, LoadedModule>();
  /**
   * Named instances, namespaced by tenant: tenant userId → (`<base>:<slug>` →
   * registry entry). In cloud mode the registry is populated per-tenant (each
   * authenticated user's lazy provisioning registers its own instances), so an
   * un-namespaced map would let two tenants that pick the same slug (e.g.
   * `generic-ai:lab`) collide/overwrite in one process-global map. Keying by
   * tenant gives each an isolated keyspace, so registration and lookup never
   * cross tenants. Base modules stay process-global (statically loaded at boot).
   */
  private readonly instancesByTenant = new Map<string, Map<string, ModuleInstance>>();

  /** The tenant whose instance keyspace and provider quota a call belongs to. */
  private currentTenantId(): string {
    return getCurrentTenant()?.userId ?? LOCAL_TENANT;
  }

  /** The current tenant's instance map (lazily created), keyed by instanceId. */
  private tenantInstances(): Map<string, ModuleInstance> {
    const tenant = this.currentTenantId();
    let map = this.instancesByTenant.get(tenant);
    if (!map) {
      map = new Map<string, ModuleInstance>();
      this.instancesByTenant.set(tenant, map);
    }
    return map;
  }

  /** Drop the instances of a tenant whose data has been erased. */
  forgetTenant(tenantId: string): void {
    this.instancesByTenant.delete(tenantId);
  }

  /** Whether {@link loadStatic} is done. Before, no instance can be registered. */
  isLoaded = false;

  /**
   * Register modules from static imports. All modules are statically known at
   * compile time; this is the only way modules enter the registry.
   */
  loadStatic(entries: StaticModuleEntry[]): void {
    for (const { manifest, factory } of entries) {
      const factoryConfig: Record<string, unknown> = {
        credentials: this.buildCredentialProvider(undefined),
      };
      // Copilot's default `log` is bare `console.*`, which bypasses M16's
      // `sanitizeLogObject` redaction. Inject the M15 logger as its log sink so
      // the base instance's output is scrubbed like every other module's.
      if (manifest.id === COPILOT_MODULE_ID) factoryConfig.log = copilotLog;
      const instance = factory(factoryConfig);
      const loaded: LoadedModule = { manifest, instance, factory };
      this.modules.set(manifest.id, loaded);
      logger.info('module:loaded', { moduleId: manifest.id });
    }
    this.isLoaded = true;
  }

  /**
   * Register a named instance of an already-loaded base module. Instance ids
   * resolve through `getModule`/`createWithConfig`/`getMetadata` to the base
   * module's factory, with credentials remapped to per-instance vault keys.
   * Throws when the base module is not loaded.
   */
  registerInstance(instance: ModuleInstance): void {
    if (!this.modules.has(instance.baseModuleId)) {
      throw new Error(
        `Cannot register instance ${instance.instanceId}: base module ${instance.baseModuleId} is not loaded`,
      );
    }
    this.tenantInstances().set(instance.instanceId, instance);
    logger.info('module:instance-registered', {
      instanceId: instance.instanceId,
      baseModuleId: instance.baseModuleId,
    });
  }

  /** Remove a named instance. Unknown ids are a no-op. */
  unregisterInstance(instanceId: string): void {
    if (this.tenantInstances().delete(instanceId)) {
      logger.info('module:instance-unregistered', { instanceId });
    }
  }

  /** Update the display name of a registered instance (no-op when unknown). */
  renameInstance(instanceId: string, displayName: string): void {
    const tenantInstances = this.tenantInstances();
    const existing = tenantInstances.get(instanceId);
    if (existing) tenantInstances.set(instanceId, { ...existing, displayName });
  }

  /** Name the key a registered instance runs on (no-op when unknown). Runs that are going follow. */
  setInstanceKey(instanceId: string, vaultKey: string): void {
    const tenantInstances = this.tenantInstances();
    const existing = tenantInstances.get(instanceId);
    if (existing) tenantInstances.set(instanceId, { ...existing, vaultKey });
  }

  /**
   * Which key an id runs on right now, for {@link findModuleKey}. Nothing for a
   * base module. An instance that isn't registered counts as one that names no key.
   */
  instanceKeyOf(id: string, baseEnvVar: string): InstanceKey | undefined {
    const instance = this.tenantInstances().get(id);
    if (!instance && !isModuleInstanceId(id)) return undefined;
    return instanceKey(instance ?? { instanceId: id }, baseEnvVar);
  }

  listInstances(): ModuleInstance[] {
    return Array.from(this.tenantInstances().values());
  }

  /**
   * Every id this registry can resolve: the loaded base modules plus the
   * current tenant's instances — exactly the two maps {@link resolve} consults,
   * so `listModuleIds().includes(id)` iff `getModule(id)` is defined.
   *
   * Distinct from {@link listModules}, which builds full metadata (credential
   * state and all) for each entry. Callers that only need to know whether an id
   * is real — notably anything about to put one in a file path — should use
   * this and take the string from the returned list rather than reusing their
   * own untrusted input.
   */
  listModuleIds(): string[] {
    return [...this.modules.keys(), ...this.tenantInstances().keys()];
  }

  /**
   * Resolve a module or instance id to its loaded base module. For instance
   * ids the returned `instance` field carries the registry entry.
   */
  private resolve(id: string): { loaded: LoadedModule; instance?: ModuleInstance } | undefined {
    const direct = this.modules.get(id);
    if (direct) return { loaded: direct };
    const instance = this.tenantInstances().get(id);
    if (!instance) return undefined;
    const base = this.modules.get(instance.baseModuleId);
    if (!base) return undefined;
    return { loaded: base, instance };
  }

  /** {@link findModuleKey} in a session's vault. Nothing is found without a session. */
  private findKey(
    baseKey: string,
    own: InstanceKey | undefined,
    sessionId: string | undefined,
  ): ModuleKey | undefined {
    return findModuleKey(baseKey, own, (key) => credentialStore.getOptional(key, sessionId));
  }

  /**
   * Build the `CredentialProvider` adapter handed to module factories. The
   * provider is bound to a specific browser session id so credentials resolve
   * through the unlocked vault, never `process.env`.
   *
   * For a named instance {@link findModuleKey} says which key that is. The
   * instance is looked up again at every call, because somebody can give it
   * another key during a run, and its key could be billed. That happens in the
   * tenant of now, since a run may ask from outside of it. One that was deleted
   * meanwhile keeps the key it had last, or none.
   */
  private buildCredentialProvider(
    sessionId: string | undefined,
    instance?: ModuleInstance,
  ): CredentialProvider {
    const tenant = this.currentTenantId();
    let latest = instance;
    return {
      get: (key: string) => {
        if (latest) {
          latest = this.instancesByTenant.get(tenant)?.get(latest.instanceId) ?? latest;
        }
        const own = latest && instanceKey(latest, key);
        return (
          this.findKey(key, own, sessionId)?.value ??
          // Nothing was found, so this only says why.
          credentialStore.get(neededModuleKey(key, own), sessionId)
        );
      },
    };
  }

  /**
   * Create a fresh module instance with the given extra config merged on top
   * of the standard credentials config.  Used to honour per-project config
   * values (e.g. `free`) that are not available at module-load time.
   * Returns `undefined` if the module is not loaded.
   */
  createWithConfig(
    id: string,
    extraConfig: Record<string, unknown>,
    sessionId: string | undefined,
  ): TranslationModule | undefined {
    const resolved = this.resolve(id);
    if (!resolved) return undefined;
    const { loaded, instance } = resolved;
    const baseId = loaded.manifest.id;
    const config = baseId === COPILOT_MODULE_ID ? normalizeCopilotConfig(extraConfig) : extraConfig;

    const factoryConfig =
      baseId === COPILOT_MODULE_ID
        ? {
            ...config,
            // Default copilot's log to the redacting M15 logger (see loadStatic).
            // A caller-supplied function `log` (e.g. M9's run-scoped log sink)
            // still wins; resolved explicitly rather than by spread order so a
            // non-function `log` from open-schema persisted config can't clobber
            // the default with a non-callable value.
            log: typeof config.log === 'function' ? config.log : copilotLog,
            clientFactory: copilotClientPool.acquire.bind(copilotClientPool),
            releaseClient: copilotClientPool.release.bind(copilotClientPool),
          }
        : config;
    const requestTimeoutMs =
      getGlobalConfigStore().cachedSettings()?.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
    const maxOutputTokens =
      getGlobalConfigStore().cachedSettings()?.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS;
    return loaded.factory({
      ...factoryConfig,
      requestTimeoutMs,
      maxOutputTokens,
      // Rate/concurrency pool for this module: the tenant that owns the BYOK
      // quota plus the id actually resolved, so two tenants — and two named
      // instances of one base module — never share a gate. Set after the config
      // spread so persisted config cannot claim another tenant's pool.
      limiterKey: `${this.currentTenantId()}::${id}`,
      credentials: this.buildCredentialProvider(sessionId, instance),
    });
  }

  /**
   * Resolves named instance ids too: `getModule('generic-ai:lab')` returns
   * the base module's default instance (used e.g. by M9's batch-capability
   * check); unregistered instance ids return undefined like any unknown id.
   */
  getModule(id: string): TranslationModule | undefined {
    return this.resolve(id)?.loaded.instance;
  }

  /**
   * Resolves the tri-state credential status of an id. `vaultFileExists`
   * is supplied by the caller (the vault file check is async filesystem I/O
   * owned by the routes layer); when false, a locked session with missing
   * keys reports `missing`.
   *
   * A key counts as present when {@link findModuleKey} finds one to run on. So
   * an instance that shares the base credential reports `ok`, not `missing`.
   */
  private credentialState(
    keys: readonly VaultKeyNames[],
    sessionId: string | undefined,
    vaultFileExists: boolean,
  ): Pick<ModuleMetadata, 'credentialsAvailable' | 'credentialStatus' | 'missingKeys'> {
    const missing = keys.filter((k) => !this.findKey(k.baseKey, k.own, sessionId));
    if (missing.length === 0) {
      return { credentialsAvailable: true, credentialStatus: 'ok', missingKeys: [] };
    }
    if (vaultFileExists && !credentialStore.isUnlocked(sessionId)) {
      return { credentialsAvailable: false, credentialStatus: 'vault-locked', missingKeys: [] };
    }
    return {
      credentialsAvailable: false,
      credentialStatus: 'missing',
      missingKeys: missing.map(shownKeyName),
    };
  }

  /** What {@link ModuleMetadata} says about the key a module runs on. */
  private keyFacts(
    baseModuleId: string,
    key: VaultKeyNames | undefined,
    sessionId: string | undefined,
  ): Pick<ModuleMetadata, 'vaultKey' | 'keySource' | 'keyTier'> {
    const found = key ? this.findKey(key.baseKey, key.own, sessionId) : undefined;
    if (!sessionId || !found) return {};
    const { vaultKey, keySource, value } = found;
    const info = credentialStore.keyInfo(sessionId)[vaultKey];
    const keyTier = tierOfKey(freeTierProvider(baseModuleId), value, info);
    return { vaultKey, keySource, ...(keyTier ? { keyTier } : {}) };
  }

  /**
   * Build the {@link ModuleMetadata} for one resolved entry — a base module
   * (`instance` undefined) or one of its named instances. Shared by
   * {@link listModules} (mapped over every entry) and {@link getMetadata}
   * (called once for the single resolved id, so per-id cost stays O(1)).
   */
  private metadataFor(
    loaded: LoadedModule,
    instance: ModuleInstance | undefined,
    sessionId: string | undefined,
    vaultFileExists: boolean,
    global?: GlobalConfig,
  ): ModuleMetadata {
    const { manifest } = loaded;
    // Global-config enable/active state for this id. Passing `undefined` for the
    // project entry yields the pure global gate ("is this instance enabled/active
    // in global config"). When no global config is supplied, fall back to the
    // resolver's own defaults (enabled=false, active=true) without a lookup.
    const entryId = instance ? instance.instanceId : manifest.id;
    const { enabled, active } = global
      ? resolveEffectiveModuleConfig(entryId, global, undefined)
      : { enabled: false, active: true };
    const keys = (manifest.requiredEnvVars ?? []).map((baseKey) => ({
      baseKey,
      own: instance && instanceKey(instance, baseKey),
    }));
    const aboutKeys = {
      requiredEnvVars: keys.map(shownKeyName),
      ...this.credentialState(keys, sessionId, vaultFileExists),
      ...this.keyFacts(manifest.id, keys[0], sessionId),
    };
    if (!instance) {
      return {
        id: manifest.id,
        name: manifest.name,
        version: manifest.version,
        capabilities: manifest.capabilities,
        costTier: manifest.costTier,
        configSchema: manifest.configSchema,
        supportsJudge: typeof loaded.instance.judgeTranslations === 'function',
        supportsAiRetranslate: typeof loaded.instance.retryWithFeedback === 'function',
        instanceable: manifest.instanceable !== false,
        enabled,
        active,
        ...aboutKeys,
      };
    }
    return {
      id: instance.instanceId,
      name: instance.displayName,
      version: manifest.version,
      capabilities: manifest.capabilities,
      costTier: manifest.costTier,
      configSchema: manifest.configSchema,
      supportsJudge: typeof loaded.instance.judgeTranslations === 'function',
      supportsAiRetranslate: typeof loaded.instance.retryWithFeedback === 'function',
      // Instances of instances are not allowed.
      instanceable: false,
      enabled,
      active,
      ...aboutKeys,
      ...(instance.vaultKey !== undefined ? { linkedKey: instance.vaultKey } : {}),
      ...(instance.madeFor !== undefined ? { madeFor: instance.madeFor } : {}),
      baseModuleId: instance.baseModuleId,
    };
  }

  listModules(
    sessionId?: string,
    vaultFileExists = false,
    global?: GlobalConfig,
  ): ModuleMetadata[] {
    const base = Array.from(this.modules.values()).map((loaded) =>
      this.metadataFor(loaded, undefined, sessionId, vaultFileExists, global),
    );
    const instances: ModuleMetadata[] = [];
    for (const instance of this.tenantInstances().values()) {
      const loaded = this.modules.get(instance.baseModuleId);
      if (!loaded) continue;
      instances.push(this.metadataFor(loaded, instance, sessionId, vaultFileExists, global));
    }
    return [...base, ...instances];
  }

  getMetadata(
    id: string,
    sessionId?: string,
    vaultFileExists = false,
    global?: GlobalConfig,
  ): ModuleMetadata | undefined {
    const resolved = this.resolve(id);
    if (!resolved) return undefined;
    return this.metadataFor(resolved.loaded, resolved.instance, sessionId, vaultFileExists, global);
  }

  /**
   * Resolve a module/instance id + session to the (provider, apiKey, baseURL) a
   * raw chat call needs. The key comes from the same provider a module is handed,
   * so it is the one the module would run on. Throws
   * {@link UnsupportedChatModuleError} when the id is unknown or maps to a
   * non-chat provider (deepl/pseudo/copilot); propagates `VaultLockedError` /
   * `MissingCredentialError` from the credential lookup, and a `validateBaseURL`
   * error for an unsafe generic-ai endpoint.
   *
   * `baseURL` stays unset for the fixed cloud providers (they don't use one).
   * For generic-ai it comes from the (async) global/per-project config, so this
   * method is async solely for that branch — `getGlobalConfigStore().load()` is
   * a cache hit after the first call, so the extra await costs the fixed
   * providers nothing meaningful. Mirrors M5's `CATEGORY_CAPABLE_MODULES`
   * simplification: generic-ai always resolves to `openai-compatible` here,
   * ignoring the `format: 'anthropic'` config option (not wired for chat, same
   * as category-gen).
   */
  async resolveChatTarget(
    id: string,
    sessionId: string | undefined,
  ): Promise<{ provider: ProviderType; apiKey: string; baseURL?: string }> {
    const resolved = this.resolve(id);
    if (!resolved) throw new UnsupportedChatModuleError(id);
    const { loaded, instance } = resolved;
    const baseModuleId = instance?.baseModuleId ?? loaded.manifest.id;

    let provider = CHAT_PROVIDER_BY_MODULE[baseModuleId];
    let baseURL: string | undefined;
    if (baseModuleId === GENERIC_AI_MODULE_ID) {
      const global = await getGlobalConfigStore().load();
      const cfg = resolveEffectiveModuleConfig(id, global, undefined).config as {
        baseURL?: unknown;
        allowInsecureHttp?: unknown;
      };
      baseURL = typeof cfg.baseURL === 'string' ? cfg.baseURL : undefined;
      // Same SSRF gate every other AI flow applies to a custom baseURL (see
      // M5's suggestCategories / the translate path) — a raw chat call must not
      // get a free pass to an unvalidated endpoint.
      validateBaseURL(baseURL, coerceBoolean(cfg.allowInsecureHttp));
      provider = 'openai-compatible';
    }
    if (!provider) throw new UnsupportedChatModuleError(id);

    const primaryVar = loaded.manifest.requiredEnvVars?.[0];
    if (!primaryVar) throw new UnsupportedChatModuleError(id);

    // A local generic-ai endpoint (Ollama/LM Studio) commonly needs no key —
    // mirrors M5-content-classifier's identical openai-compatible leniency —
    // so a missing GENERIC_API_KEY is not fatal; every other provider still
    // propagates the credential error.
    let apiKey = '';
    try {
      apiKey = this.buildCredentialProvider(sessionId, instance).get(primaryVar);
    } catch (err) {
      if (provider !== 'openai-compatible') throw err;
    }

    return { provider, apiKey, ...(baseURL ? { baseURL } : {}) };
  }

  async destroyAll(): Promise<void> {
    for (const { instance } of this.modules.values()) {
      try {
        await instance.destroy?.();
      } catch {
        // best-effort cleanup
      }
    }
    this.modules.clear();
    this.instancesByTenant.clear();
  }

  /**
   * Destroy and remove a single loaded module, calling the module's optional
   * `destroy()` hook. For named instance ids this only unregisters the
   * instance (the shared base module instance stays alive).
   */
  async destroyModule(id: string): Promise<void> {
    if (this.tenantInstances().has(id)) {
      this.unregisterInstance(id);
      return;
    }
    const loaded = this.modules.get(id);
    if (loaded) {
      try {
        await loaded.instance.destroy?.();
      } catch {
        // best-effort cleanup
      }
      this.modules.delete(id);
    }
  }
}

export const moduleRegistry = new ModuleRegistry();
