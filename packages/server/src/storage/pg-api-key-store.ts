import { MAX_ACTIVE_API_KEYS } from '@zercade-dev/narn-shared';
import type { ApiKeyPermission, ApiKeySummary } from '@zercade-dev/narn-shared';
import { withTransaction, type Queryable, type TenantDb } from './pg/pool.js';
import type { ApiKeyStore, NewApiKey, StoredApiKey } from './types.js';

/** Expired keys stay listed this long, so their owner can see why one stopped. */
const KEEP_EXPIRED_DAYS = 90;

interface ApiKeyRow {
  id: string;
  user_id: string;
  name: string;
  secret_hash: string;
  hint: string;
  permissions: ApiKeyPermission[];
  project_ids: string[] | null;
  created_at: Date;
  expires_at: Date;
  last_used_at: Date | null;
}

export class ApiKeyLimitError extends Error {
  readonly statusCode = 409;

  constructor() {
    super(`You can have at most ${MAX_ACTIVE_API_KEYS} API keys at a time. Delete one first.`);
    this.name = 'ApiKeyLimitError';
  }
}

function toSummary(row: ApiKeyRow): ApiKeySummary {
  return {
    id: row.id,
    name: row.name,
    hint: row.hint,
    permissions: row.permissions,
    projectIds: row.project_ids,
    createdAt: row.created_at.toISOString(),
    expiresAt: row.expires_at.toISOString(),
    lastUsedAt: row.last_used_at?.toISOString() ?? null,
  };
}

/**
 * Lets one request at a time change how many keys the ambient tenant has.
 * Counting and writing are two statements, so two requests at once could both
 * see room for one more key.
 */
async function lockKeys(tx: Queryable): Promise<void> {
  await tx.query(
    `select pg_advisory_xact_lock(hashtextextended('api-keys:' || current_setting('app.user_id'), 0))`,
  );
}

/** Throws when more keys work than are allowed. Undoes the transaction that way. */
async function assertWithinLimit(tx: Queryable): Promise<void> {
  const { rows } = await tx.query<{ n: number }>(
    'select count(*)::int as n from api_keys where expires_at > now()',
  );
  if (rows[0]!.n > MAX_ACTIVE_API_KEYS) throw new ApiKeyLimitError();
}

/**
 * API keys of the ambient tenant (migration 0034). RLS confines every
 * statement to that tenant, except {@link findForSignIn}, which runs before a
 * tenant is known.
 */
export class PgApiKeyStore implements ApiKeyStore {
  private readonly db: TenantDb;
  constructor(db: TenantDb) {
    this.db = db;
  }

  async list(): Promise<ApiKeySummary[]> {
    const { rows } = await this.db.query<ApiKeyRow>(
      'select * from api_keys order by created_at desc, id desc',
    );
    return rows.map(toSummary);
  }

  async create(key: NewApiKey): Promise<ApiKeySummary> {
    return withTransaction(this.db, async (tx) => {
      await lockKeys(tx);
      await tx.query(
        `delete from api_keys where expires_at < now() - interval '${KEEP_EXPIRED_DAYS} days'`,
      );
      const { rows } = await tx.query<ApiKeyRow>(
        `insert into api_keys
           (id, user_id, name, secret_hash, hint, permissions, project_ids, expires_at)
         values ($1, current_setting('app.user_id'), $2, $3, $4, $5, $6, $7)
         returning *`,
        [
          key.id,
          key.name,
          key.secretHash,
          key.hint,
          key.permissions,
          key.projectIds,
          key.expiresAt.toISOString(),
        ],
      );
      await assertWithinLimit(tx);
      return toSummary(rows[0]!);
    });
  }

  async extend(id: string, expiresAt: Date): Promise<ApiKeySummary | null> {
    return withTransaction(this.db, async (tx) => {
      await lockKeys(tx);
      const { rows } = await tx.query<ApiKeyRow>(
        'update api_keys set expires_at = $2 where id = $1 returning *',
        [id, expiresAt.toISOString()],
      );
      if (!rows[0]) return null;
      await assertWithinLimit(tx);
      return toSummary(rows[0]);
    });
  }

  async revoke(id: string): Promise<boolean> {
    const { rows } = await this.db.query('delete from api_keys where id = $1 returning id', [id]);
    return rows.length > 0;
  }

  async touch(id: string): Promise<void> {
    await this.db.query(
      `update api_keys set last_used_at = now()
       where id = $1 and (last_used_at is null or last_used_at < now() - interval '1 minute')`,
      [id],
    );
  }

  async findForSignIn(id: string): Promise<StoredApiKey | null> {
    const { rows } = await this.db.pool.query<ApiKeyRow>('select * from narn_api_key_by_id($1)', [
      id,
    ]);
    const row = rows[0];
    return row ? { ...toSummary(row), userId: row.user_id, secretHash: row.secret_hash } : null;
  }
}
