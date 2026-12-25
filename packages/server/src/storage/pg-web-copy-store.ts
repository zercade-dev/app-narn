import type { Glossary, Project, StringEntry } from '@zercade-dev/narn-shared';
import type { KeyInfo } from '../sync/protocol.js';
import type { Queryable, TenantDb } from './pg/pool.js';
import { STRINGS_DIGEST } from './pg-string-store.js';
import { getStringStore } from './registry.js';
import type {
  CopyText,
  CopyWriter,
  SetAside,
  UnsentText,
  WebConnection,
  WebCopy,
  WebCopyStore,
} from './types.js';

interface CopyRow {
  project_id: string;
  address: string;
  web_id: string;
  data: Omit<WebCopy, 'projectId' | 'address' | 'webId'>;
}

interface TextRow {
  entry_id: string;
  language: string;
  base: CopyText['base'];
  unsent: boolean;
  sent: string[];
  set_aside: CopyText['setAside'];
}

const COPIES = 'select project_id, address, web_id, data from web_copies';
const OLDEST_FIRST = 'order by changed_at, entry_id, language';

const toCopy = ({ project_id, address, web_id, data }: CopyRow): WebCopy => ({
  projectId: project_id,
  address,
  webId: web_id,
  ...data,
});

const toText = ({ entry_id, language, base, unsent, sent, set_aside }: TextRow): CopyText => ({
  entryId: entry_id,
  language,
  base,
  isUnsent: unsent,
  sent,
  setAside: set_aside,
});

/** See {@link CopyWriter}. Knows the tables like `restoreProject` does. */
class PgCopyWriter implements CopyWriter {
  constructor(
    private readonly tx: Queryable,
    private readonly projectId: string,
  ) {}

  async readCopy(): Promise<WebCopy | null> {
    const { rows } = await this.tx.query<CopyRow>(`${COPIES} where project_id = $1`, [
      this.projectId,
    ]);
    return rows[0] ? toCopy(rows[0]) : null;
  }

  async readEntries(ids?: readonly string[]): Promise<StringEntry[]> {
    const { rows } = await this.tx.query<{ data: StringEntry }>(
      `select data from strings
       where project_id = $1 and ($2::text[] is null or id = any($2)) order by seq`,
      [this.projectId, ids ?? null],
    );
    return rows.map(({ data }) => data);
  }

  async readTexts(entryIds?: readonly string[]): Promise<CopyText[]> {
    const { rows } = await this.tx.query<TextRow>(
      `select entry_id, language, base, unsent, sent, set_aside from web_copy_texts
       where project_id = $1 and ($2::text[] is null or entry_id = any($2)) ${OLDEST_FIRST}`,
      [this.projectId, entryIds ?? null],
    );
    return rows.map(toText);
  }

  async readStrings(): Promise<string> {
    const { rows } = await this.tx.query<{ strings: string }>(
      `select ${STRINGS_DIGEST} as strings from strings where project_id = $1`,
      [this.projectId],
    );
    return rows[0]!.strings;
  }

  async writeProject(project: Project): Promise<void> {
    // Comes first, because only members may write the other rows.
    await this.tx.query(
      `insert into project_members (project_id, user_id, role)
       values ($1, current_setting('app.user_id'), 'owner')
       on conflict (project_id, user_id) do nothing`,
      [this.projectId],
    );
    await this.tx.query(
      `insert into projects (id, tenant_id, data) values ($1, current_setting('app.user_id'), $2)
       on conflict (id) do update set data = excluded.data`,
      [this.projectId, JSON.stringify(project)],
    );
  }

  async writeLanguages(languages: readonly string[]): Promise<void> {
    await this.becomeOwner();
    await this.tx.query(
      `update project_members set role = 'collaborator', writable_languages = $2
       where project_id = $1 and user_id = current_setting('app.user_id')`,
      [this.projectId, languages],
    );
  }

  /** Only an owner may make somebody a collaborator, also oneself. */
  private async becomeOwner(): Promise<void> {
    await this.tx.query(
      `update project_members set role = 'owner', writable_languages = '{}'
       where project_id = $1 and user_id = current_setting('app.user_id')`,
      [this.projectId],
    );
  }

  async writeCopy({ projectId, address, webId, ...data }: WebCopy): Promise<void> {
    await this.tx.query(
      `insert into web_copies (project_id, tenant_id, address, web_id, data)
       values ($1, current_setting('app.user_id'), $2, $3, $4)
       on conflict (project_id) do update set data = excluded.data`,
      [projectId, address, webId, JSON.stringify(data)],
    );
  }

  async writeEntries(entries: readonly StringEntry[]): Promise<void> {
    if (entries.length === 0) return;
    await this.tx.query(
      `insert into strings (project_id, id, tenant_id, data)
       select $1, id, current_setting('app.user_id'), data::jsonb
       from unnest($2::text[], $3::text[]) with ordinality as new_rows(id, data, position)
       order by position
       on conflict (project_id, id) do update set data = excluded.data`,
      [this.projectId, entries.map(({ id }) => id), entries.map((entry) => JSON.stringify(entry))],
    );
  }

  async removeAllEntries(): Promise<void> {
    await this.tx.query('delete from strings where project_id = $1', [this.projectId]);
  }

  async writeGlossaries(
    glossaries: readonly Glossary[],
    overrides: Readonly<Record<string, boolean>>,
  ): Promise<void> {
    await this.tx.query('delete from glossaries where project_id = $1', [this.projectId]);
    for (const glossary of glossaries) {
      await this.tx.query(
        `insert into glossaries (project_id, id, tenant_id, data)
         values ($1, $2, current_setting('app.user_id'), $3)`,
        [this.projectId, glossary.id, JSON.stringify(glossary)],
      );
    }
    await this.tx.query(
      `insert into glossary_overrides (project_id, tenant_id, overrides)
       values ($1, current_setting('app.user_id'), $2)
       on conflict (project_id) do update set overrides = excluded.overrides`,
      [this.projectId, JSON.stringify(overrides)],
    );
  }

  async writeTexts(texts: readonly CopyText[]): Promise<void> {
    if (texts.length === 0) return;
    await this.tx.query(
      `insert into web_copy_texts
         (project_id, entry_id, language, tenant_id, base, set_aside, unsent, sent)
       select $1, entry_id, language, current_setting('app.user_id'), base::jsonb, set_aside::jsonb,
              unsent, array(select jsonb_array_elements_text(sent::jsonb))
       from unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::boolean[], $7::text[])
         as texts(entry_id, language, base, set_aside, unsent, sent)
       on conflict (project_id, entry_id, language) do update
         set base = excluded.base, set_aside = excluded.set_aside, unsent = excluded.unsent,
             sent = excluded.sent, changed_at = excluded.changed_at`,
      [
        this.projectId,
        texts.map(({ entryId }) => entryId),
        texts.map(({ language }) => language),
        texts.map(({ base }) => base && JSON.stringify(base)),
        texts.map(({ setAside }) => setAside && JSON.stringify(setAside)),
        texts.map(({ isUnsent }) => isUnsent),
        texts.map(({ sent }) => JSON.stringify(sent)),
      ],
    );
  }

  async removeTexts(texts: readonly Pick<CopyText, 'entryId' | 'language'>[]): Promise<void> {
    if (texts.length === 0) return;
    await this.tx.query(
      `delete from web_copy_texts using unnest($2::text[], $3::text[]) as gone(entry_id, language)
       where project_id = $1 and web_copy_texts.entry_id = gone.entry_id
         and web_copy_texts.language = gone.language`,
      [this.projectId, texts.map(({ entryId }) => entryId), texts.map(({ language }) => language)],
    );
  }

  async release(): Promise<void> {
    await this.tx.query('delete from web_copies where project_id = $1', [this.projectId]);
    await this.tx.query('delete from web_copy_texts where project_id = $1', [this.projectId]);
    await this.becomeOwner();
  }
}

/** PG adapter of {@link WebCopyStore} (migration 0034). */
export class PgWebCopyStore implements WebCopyStore {
  constructor(private readonly db: TenantDb) {}

  async getConnection(): Promise<WebConnection | null> {
    const { rows } = await this.db.query<{ data: WebConnection }>(
      'select data from web_connection',
    );
    return rows[0]?.data ?? null;
  }

  async saveConnection(connection: WebConnection): Promise<void> {
    await this.db.query(
      `insert into web_connection (tenant_id, data) values (current_setting('app.user_id'), $1)
       on conflict (tenant_id) do update set data = excluded.data`,
      [JSON.stringify(connection)],
    );
  }

  async updateInfo(key: string, info: KeyInfo): Promise<void> {
    await this.db.query(
      `update web_connection set data = jsonb_set(data, '{info}', $2) where data->>'key' = $1`,
      [key, JSON.stringify(info)],
    );
  }

  async removeConnection(): Promise<void> {
    await this.db.query('delete from web_connection');
  }

  async listCopies(): Promise<WebCopy[]> {
    const { rows } = await this.db.query<CopyRow>(`${COPIES} order by project_id`);
    return rows.map(toCopy);
  }

  async getCopy(projectId: string): Promise<WebCopy | null> {
    const { rows } = await this.db.query<CopyRow>(`${COPIES} where project_id = $1`, [projectId]);
    return rows[0] ? toCopy(rows[0]) : null;
  }

  async listUnsent(projectId: string, limit: number): Promise<UnsentText[]> {
    const { rows } = await this.db.query<TextRow & Pick<UnsentText, 'mine' | 'check'>>(
      `select t.entry_id, t.language, t.base,
              s.data->'translations'->t.language as mine, s.data->'lqaResults'->t.language as check
         from (select * from web_copy_texts
                where project_id = $1 and unsent ${OLDEST_FIRST} limit $2) as t
         left join strings s on s.project_id = t.project_id and s.id = t.entry_id
         ${OLDEST_FIRST}`,
      [projectId, limit],
    );
    return rows.map(({ entry_id, language, base, mine, check }) => ({
      entryId: entry_id,
      language,
      base,
      mine,
      check,
    }));
  }

  async noteSent(projectId: string, texts: Parameters<WebCopyStore['noteSent']>[1]): Promise<void> {
    await this.db.query(
      `update web_copy_texts t set sent = array_append(t.sent, texts.value)
         from unnest($2::text[], $3::text[], $4::text[]) as texts(entry_id, language, value)
        where t.project_id = $1 and t.entry_id = texts.entry_id and t.language = texts.language
          and not texts.value = any(t.sent)`,
      [
        projectId,
        texts.map(({ entryId }) => entryId),
        texts.map(({ language }) => language),
        texts.map(({ value }) => value),
      ],
    );
  }

  async listSetAside(projectId: string): Promise<(CopyText & { setAside: SetAside })[]> {
    const { rows } = await this.db.query<TextRow & { set_aside: SetAside }>(
      `select entry_id, language, base, unsent, sent, set_aside from web_copy_texts
       where project_id = $1 and set_aside is not null ${OLDEST_FIRST}`,
      [projectId],
    );
    return rows.map((row) => ({ ...toText(row), setAside: row.set_aside }));
  }

  async countTexts(): Promise<ReadonlyMap<string, { unsent: number; setAside: number }>> {
    const { rows } = await this.db.query<{ project_id: string; unsent: number; aside: number }>(
      `select project_id, count(*) filter (where unsent)::int as unsent,
              count(*) filter (where set_aside is not null)::int as aside
         from web_copy_texts group by project_id`,
    );
    return new Map(
      rows.map(({ project_id, unsent, aside }) => [project_id, { unsent, setAside: aside }]),
    );
  }

  change<T>(projectId: string, work: (writer: CopyWriter) => Promise<T>): Promise<T> {
    return getStringStore().writeTogether(projectId, async (tx) => {
      await tx.query(`select set_config('app.from_web', '1', true)`);
      return work(new PgCopyWriter(tx, projectId));
    });
  }
}
