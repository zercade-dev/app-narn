import type {
  GlobalConfig,
  GlobalModuleConfigEntry,
  ModuleInstance,
  WorkspaceSettings,
} from '@zercade-dev/narn-shared';
// Import the schema from the schema-only module (NOT from
// `M19-global-config-store.ts`): the latter transitively imports `utils/fs.ts`,
// which would pull the M15 logger into the storage registry's eager import graph
// (the server test setup imports that registry) and break logger-mocking suites
// such as fs-utils.coverage. The schema module imports no I/O.
import { globalConfigSchema } from '../modules/M19-global-config-schema.js';
import type { Queryable } from './pg/pool.js';
import { withTransaction } from './pg/pool.js';
import { getCurrentTenant, requireTenant } from './pg/tenant-context.js';
import type { GlobalConfigStore } from './types.js';

interface ModuleConfigRow {
  module_id: string;
  enabled: boolean | null;
  active: boolean | null;
  config: Record<string, unknown>;
}

interface ModuleInstanceRow {
  instance_id: string;
  base_module_id: string;
  display_name: string;
  vault_key: string | null;
  made_for: string | null;
}

const INSTANCE_COLUMNS = 'instance_id, base_module_id, display_name, vault_key, made_for';

function toInstance(row: ModuleInstanceRow): ModuleInstance {
  return {
    instanceId: row.instance_id,
    baseModuleId: row.base_module_id,
    displayName: row.display_name,
    ...(row.vault_key !== null ? { vaultKey: row.vault_key } : {}),
    // A newer version may know more of these.
    ...(row.made_for === 'freeway' ? { madeFor: row.made_for } : {}),
  };
}

async function insertInstance(db: Queryable, instance: ModuleInstance): Promise<void> {
  await db.query(
    `insert into module_instances (tenant_id, ${INSTANCE_COLUMNS})
     values (current_setting('app.user_id'), $1, $2, $3, $4, $5)`,
    [
      instance.instanceId,
      instance.baseModuleId,
      instance.displayName,
      instance.vaultKey ?? null,
      instance.madeFor ?? null,
    ],
  );
}

export class PgGlobalConfigStore implements GlobalConfigStore {
  private readonly db: Queryable;
  // Per-tenant in-process cache. A singleton store instance is shared across
  // tenants in the cloud, so a single GlobalConfig field would let tenant A's
  // cached config be returned to tenant B with no SQL — invisible to RLS. Key
  // by the request's tenant (the app.user_id GUC). One 'local' key locally.
  //
  // A change takes the slot of its tenant away. Whoever reads or saves for a
  // while holds the slot it began with, so what it has then isn't cached any
  // more: an instance would keep a key that somebody has just taken away from it.
  private readonly cache = new Map<string, { config?: GlobalConfig }>();
  constructor(db: Queryable) {
    this.db = db;
  }

  private slot(): { config?: GlobalConfig } {
    const { userId } = requireTenant();
    const slot = this.cache.get(userId) ?? {};
    this.cache.set(userId, slot);
    return slot;
  }

  /** Call it once the change is committed. Before, a read could cache the old state again. */
  private forgetChanged(): void {
    this.forget(requireTenant().userId);
  }

  /** After a save that began with `slotBefore`. */
  private cacheSaved(config: GlobalConfig, slotBefore: { config?: GlobalConfig }): void {
    const { userId } = requireTenant();
    const isLatest = this.cache.get(userId) === slotBefore;
    this.forget(userId);
    if (isLatest) this.cache.set(userId, { config });
  }

  async load(): Promise<GlobalConfig> {
    const slot = this.slot();
    if (slot.config) return slot.config;
    const [cfgRows, instRows, setRows, metaRows] = await Promise.all([
      this.db.query<ModuleConfigRow>(
        'select module_id, enabled, active, config from module_configs',
      ),
      this.db.query<ModuleInstanceRow>(`select ${INSTANCE_COLUMNS} from module_instances`),
      this.db.query<{ data: WorkspaceSettings }>('select data from workspace_settings'),
      this.db.query<{ schema_version: number | null }>(
        'select schema_version from global_config_meta',
      ),
    ]);
    const moduleConfigs: Record<string, GlobalModuleConfigEntry> = {};
    for (const r of cfgRows.rows) {
      const entry: GlobalModuleConfigEntry = { config: r.config ?? {} };
      if (r.enabled !== null) entry.enabled = r.enabled;
      if (r.active !== null) entry.active = r.active;
      // Lazy legacy split: active absent but enabled present ⇒ active := enabled.
      if (entry.active === undefined && entry.enabled !== undefined) entry.active = entry.enabled;
      moduleConfigs[r.module_id] = entry;
    }
    const cfg: GlobalConfig = { moduleConfigs };
    const instances = instRows.rows.map(toInstance);
    if (instances.length > 0) cfg.moduleInstances = instances;
    if (setRows.rows[0]?.data) cfg.settings = setRows.rows[0].data;
    const sv = metaRows.rows[0]?.schema_version;
    if (sv !== null && sv !== undefined) cfg.schemaVersion = sv;
    slot.config = cfg;
    return cfg;
  }

  forget(userId: string): void {
    this.cache.delete(userId);
  }

  cachedSettings(): WorkspaceSettings | undefined {
    const t = getCurrentTenant();
    return t ? this.cache.get(t.userId)?.config?.settings : undefined;
  }
  async getSettings(): Promise<WorkspaceSettings> {
    return (await this.load()).settings ?? {};
  }
  async listModuleInstances(): Promise<ModuleInstance[]> {
    return (await this.load()).moduleInstances ?? [];
  }

  /** Whole-config write: validate (strips unknown keys exactly like the file
   *  store did) then reconcile every table in one transaction. */
  async save(cfg: GlobalConfig): Promise<void> {
    const parsed = globalConfigSchema.parse(cfg) as GlobalConfig;
    const slotBefore = this.slot();
    await withTransaction(this.db, async (tx) => {
      await tx.query('delete from module_configs');
      for (const [moduleId, e] of Object.entries(parsed.moduleConfigs)) {
        await tx.query(
          `insert into module_configs (tenant_id, module_id, enabled, active, config)
           values (current_setting('app.user_id'), $1, $2, $3, $4)`,
          [moduleId, e.enabled ?? null, e.active ?? null, JSON.stringify(e.config ?? {})],
        );
      }
      await tx.query('delete from module_instances');
      for (const i of parsed.moduleInstances ?? []) {
        await insertInstance(tx, i);
      }
      await tx.query(
        `insert into workspace_settings (tenant_id, data)
         values (current_setting('app.user_id'), $1)
         on conflict (tenant_id) do update set data = excluded.data`,
        [JSON.stringify(parsed.settings ?? {})],
      );
      await tx.query(
        `insert into global_config_meta (tenant_id, schema_version)
         values (current_setting('app.user_id'), $1)
         on conflict (tenant_id) do update set schema_version = excluded.schema_version`,
        [parsed.schemaVersion ?? null],
      );
    });
    this.cacheSaved(parsed, slotBefore);
  }

  async updateModule(moduleId: string, entry: GlobalModuleConfigEntry): Promise<GlobalConfig> {
    const current = await this.load();
    // Resurrect-after-remove guard: an instance-id config whose instance is gone
    // must not be re-created (mirrors M19 updateModule).
    const isInstanceId = moduleId.includes(':');
    const liveInstance = (current.moduleInstances ?? []).some((i) => i.instanceId === moduleId);
    if (isInstanceId && !liveInstance) return current;
    // Partial-update merge: the route forwards exactly the fields the caller sent,
    // so an omitted `enabled`/`active` must PRESERVE the stored gate, not null it.
    // A config save (PUT { active, config }, no `enabled`) would otherwise wipe a
    // module's `enabled: true` and make it vanish from the config tab (which filters
    // on enabled === true); the enable selector (PUT { enabled, config }, no
    // `active`) would symmetrically clobber an explicit `active: false`. `??` keeps
    // an explicit `false` (only null/undefined falls through to the prior value).
    const existing = current.moduleConfigs[moduleId];
    const enabled = entry.enabled ?? existing?.enabled ?? null;
    const active = entry.active ?? existing?.active ?? null;
    await this.db.query(
      `insert into module_configs (tenant_id, module_id, enabled, active, config)
       values (current_setting('app.user_id'), $1, $2, $3, $4)
       on conflict (tenant_id, module_id) do update
         set enabled = excluded.enabled, active = excluded.active, config = excluded.config`,
      [moduleId, enabled, active, JSON.stringify(entry.config ?? {})],
    );
    this.forgetChanged();
    return this.load();
  }

  async addModuleInstance(instance: ModuleInstance): Promise<GlobalConfig> {
    const dup = await this.db.query('select 1 from module_instances where instance_id = $1', [
      instance.instanceId,
    ]);
    if (dup.rows.length > 0)
      throw new Error(`Module instance already exists: ${instance.instanceId}`);
    await insertInstance(this.db, instance);
    this.forgetChanged();
    return this.load();
  }

  async renameModuleInstance(
    instanceId: string,
    displayName: string,
  ): Promise<ModuleInstance | undefined> {
    const { rows } = await this.db.query<ModuleInstanceRow>(
      `update module_instances set display_name = $2 where instance_id = $1
       returning ${INSTANCE_COLUMNS}`,
      [instanceId, displayName],
    );
    if (!rows[0]) return undefined;
    this.forgetChanged();
    return toInstance(rows[0]);
  }

  async setInstanceKey(instanceId: string, vaultKey: string): Promise<boolean> {
    const { rows } = await this.db.query(
      'update module_instances set vault_key = $2 where instance_id = $1 returning 1',
      [instanceId, vaultKey],
    );
    if (rows.length === 0) return false;
    this.forgetChanged();
    return true;
  }

  async removeModuleInstance(instanceId: string): Promise<boolean> {
    const isRemoved = await withTransaction(this.db, async (tx) => {
      const found = await tx.query<Pick<ModuleInstanceRow, 'base_module_id' | 'made_for'>>(
        'select base_module_id, made_for from module_instances where instance_id = $1',
        [instanceId],
      );
      const [instance] = found.rows;
      if (!instance) return false;
      await tx.query('delete from module_instances where instance_id = $1', [instanceId]);
      await tx.query('delete from module_configs where module_id = $1', [instanceId]);
      // Freeway leaves the provider out if an instance somebody chose is gone.
      // Nobody chose this one, so Freeway goes back to Automatic.
      if (instance.made_for === 'freeway') {
        await tx.query(
          `update workspace_settings
             set data = data #- array['freewayInstanceOverrides', $1::text]
             where data->'freewayInstanceOverrides'->>$1::text = $2`,
          [instance.base_module_id, instanceId],
        );
      }
      return true;
    });
    if (isRemoved) this.forgetChanged();
    return isRemoved;
  }

  async updateSettings(settings: Partial<WorkspaceSettings>): Promise<GlobalConfig> {
    const slotBefore = this.slot();
    const current = await this.load();
    // null/undefined means "clear this setting" → delete the key so the runtime
    // default applies (a literal null would fail workspaceSettingsSchema).
    const mergedSettings: Record<string, unknown> = { ...current.settings };
    for (const [k, v] of Object.entries(settings)) {
      if (v === null || v === undefined) delete mergedSettings[k];
      else mergedSettings[k] = v;
    }
    const merged = globalConfigSchema.parse({
      ...current,
      settings: mergedSettings,
    }) as GlobalConfig;
    await this.db.query(
      `insert into workspace_settings (tenant_id, data)
       values (current_setting('app.user_id'), $1)
       on conflict (tenant_id) do update set data = excluded.data`,
      [JSON.stringify(merged.settings ?? {})],
    );
    this.cacheSaved(merged, slotBefore);
    return merged;
  }
}
