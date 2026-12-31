import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { LQAIssue, StringEntry, TranslationRecord } from '@zercade-dev/narn-shared';
import { ApiError, apiRequest } from '../hooks/use-api.js';
import { filterEntries, type EntryFilters } from '../lib/filter-entries.js';
import { markRunResults } from '../lib/run-results.js';
import { noteSeen } from '../lib/seen-texts.js';
import { noteTranslations } from './onboarding-store.js';
import { wasLeft } from './open-project.js';
import { accessFor, useProjectStore } from './project-store.js';
import { runAction } from './store-helpers.js';
import { onStringSync, postStringSync, type StringSyncMessage } from './string-sync.js';
import { scoped } from '../lib/shared-project.js';

type StringFilters = EntryFilters;

// Mirrors the server's bulkUpdateSchema `ids` cap (strings.ts) — kept in sync
// manually since the schema lives in the server package.
const BULK_UPDATE_CHUNK_SIZE = 1000;

/** The server's cap on the warnings one request may name. */
const IGNORE_WARNINGS_CHUNK_SIZE = 50;

/**
 * Patch type accepted by bulkUpdate. Mirrors the server's deep-merge
 * behaviour: per-language translation records may be partial so callers can
 * flip flags (e.g. needsReview) without re-supplying every field. A text
 * belongs to one entry, so the server refuses it here.
 */
export type StringEntryBulkPatch = Partial<Omit<StringEntry, 'translations'>> & {
  translations?: Record<string, Partial<Omit<TranslationRecord, 'text'>>>;
};

interface RowOptions {
  /** The rows are the work of a run, not an edit by hand: see `usePageRows`. */
  afterRun?: boolean;
}

interface StringStoreState {
  entries: StringEntry[];
  filters: StringFilters;
  loading: boolean;
  error: string | null;
  /** The project ID whose entries are currently in the store. */
  loadedProjectId: string | null;
  /**
   * An entry the string table keeps on screen: it opens the page holding it
   * (again after a filter or page-size change). The guide's quick test sets
   * it to its first pick; `null` leaves paging alone. Not persisted.
   */
  revealEntryId: string | null;
  /** The table forgets `revealEntryId` once it has opened that page. Not persisted. */
  revealOnce: boolean;

  /**
   * Loads the whole list. Resolves to whether the rows hold the answer now: not
   * after a failure (see `error`), nor when a newer load has overtaken it or the
   * project was left.
   */
  fetchEntries: (projectId: string, options?: RowOptions) => Promise<boolean>;
  /**
   * Patches in what changed on the server since the list was last read, and takes
   * out what has left the project, without a loading state. Rejects when the
   * request fails, leaving `error` alone, and resolves like `fetchEntries`.
   */
  refreshChangedEntries: (projectId: string) => Promise<boolean>;
  /** Reads one row again. One that somebody has deleted leaves the list. */
  fetchEntry: (projectId: string, id: string, options?: RowOptions) => Promise<void>;
  /** `over`: the text that a new translation replaces, if the page can show another by now. */
  updateEntry: (
    projectId: string,
    id: string,
    partial: Partial<StringEntry>,
    options?: { over?: string },
  ) => Promise<void>;
  /** Ignores warnings on one language's translation, or brings them back. */
  setWarningsIgnored: (
    projectId: string,
    id: string,
    language: string,
    warnings: LQAIssue[],
    ignored: boolean,
  ) => Promise<void>;
  /**
   * Adds a category to one entry or takes it off, and leaves its other ones alone. Waits
   * while the vault is locked.
   */
  changeCategory: (
    projectId: string,
    id: string,
    category: string,
    change: 'add' | 'remove',
  ) => Promise<void>;
  deleteEntry: (projectId: string, id: string) => Promise<void>;
  /**
   * Resolves to how many rows were changed. With `timestamps` (by id, of the texts
   * that were on the screen), the server leaves out a row whose text was replaced since.
   */
  bulkUpdate: (
    projectId: string,
    ids: string[],
    partial: StringEntryBulkPatch,
    options?: RowOptions & { timestamps?: Readonly<Record<string, number>> },
  ) => Promise<number>;
  setFilter: (patch: Partial<StringFilters>) => void;
  /** `once`: only for the next look at the table, instead of until `null` is set. */
  revealEntry: (entryId: string | null, options?: { once?: boolean }) => void;
  getFilteredEntries: () => StringEntry[];
}

/**
 * Monotonic request token for {@link StringStoreState.fetchEntries}. Captured
 * before the await and re-checked after it resolves: a fetch superseded by a
 * newer one (e.g. after a project switch) is stale, so its entries are dropped
 * rather than committed with the wrong `loadedProjectId` — which would otherwise
 * leave StringTable/ComparisonTab stuck on a permanent loading spinner.
 */
let entriesFetchToken = 0;

/**
 * The latest `updatedAt` the list route has answered with: a refresh asks for
 * what came after it. Own saves and other tabs never move it, because a result
 * stored shortly before them would then never be asked for. With another `version`,
 * asking for that is not enough (see `readList`).
 */
let listReadUpTo: { projectId: string; updatedAt: number; version: string | null } | null = null;

/**
 * Asks the list route. The `version` is another one after strings were deleted, or all of
 * them replaced by a restored backup: the rows that have changed since don't show that.
 */
async function readList(projectId: string, query = '') {
  const list = { rows: [] as StringEntry[], version: null as string | null };
  list.rows = await apiRequest<StringEntry[]>(`/projects/${projectId}/strings${query}`, {
    onResponse: ({ headers }) => {
      list.version = headers.get('X-Strings-Version');
    },
  });
  return list;
}

/**
 * A row imported from a computer with a wrong clock can be stamped ahead of
 * time. It does not count, or nothing would be asked for until that time.
 */
const latestStamp = (entries: readonly StringEntry[], atLeast = 0): number => {
  const limit = Date.now() + 60_000;
  return entries.reduce(
    (latest, { updatedAt }) => (updatedAt > latest && updatedAt <= limit ? updatedAt : latest),
    atLeast,
  );
};

const byId = (entries: readonly StringEntry[]) => new Map(entries.map((e) => [e.id, e]));

const isGone = (err: unknown): boolean => err instanceof ApiError && err.status === 404;

/**
 * What to show when the server answers with a row. The answer can be late: a row
 * that was replaced since the request (`before`) stays when its stamp is later.
 * Stamps alone cannot decide it: after a restored backup the right rows carry
 * older ones.
 */
const newest = (now: StringEntry, answer: StringEntry, before?: StringEntry): StringEntry =>
  now !== before && now.updatedAt > answer.updatedAt ? now : answer;

/** Another project can be open when the server answers, with the same text under the same id. */
const isOther = ({ loadedProjectId }: StringStoreState, projectId: string): boolean =>
  loadedProjectId !== null && loadedProjectId !== projectId;

/** Shows the rows the server has answered with. `before`: the rows when it was asked. */
const takeOver =
  (projectId: string, answers: StringEntry[], before: readonly StringEntry[]) =>
  (s: StringStoreState): Partial<StringStoreState> => {
    if (isOther(s, projectId)) return s;
    const updated = byId(answers);
    const was = byId(before.filter((e) => updated.has(e.id)));
    return {
      entries: s.entries.map((e) => {
        const answer = updated.get(e.id);
        return answer ? newest(e, answer, was.get(e.id)) : e;
      }),
    };
  };

const without =
  (projectId: string, id: string) =>
  (s: StringStoreState): Partial<StringStoreState> =>
    isOther(s, projectId) ? s : { entries: s.entries.filter((e) => e.id !== id) };

/** The store's initial filter set — also the reset base for drill-downs. */
export const DEFAULT_STRING_FILTERS: EntryFilters = {
  search: '',
  // Off: a new project lists every entry, translated or not, so a file that
  // came translated does not open on an empty list.
  untranslatedOnly: false,
  overflowOnly: false,
  tooLong: false,
  lqaFailed: false,
  needsReview: false,
  fromOrphans: false,
  sameAsSource: false,
  placeholderMismatch: false,
  flaggedNewOnly: false,
  activeLanguages: [],
  sources: [],
  categories: [],
  glossaryIds: [],
  tones: [],
  visibleLanguages: [],
  runId: '',
  orderMode: 'import',
  filterMode: 'AND',
  freewayTierBelow: null,
  freewayBelowTarget: false,
};

export const useStringStore = create<StringStoreState>()(
  persist(
    (set, get) => ({
      entries: [],
      filters: { ...DEFAULT_STRING_FILTERS },
      revealEntryId: null,
      revealOnce: false,
      loading: false,
      error: null,
      loadedProjectId: null,

      fetchEntries: async (projectId, { afterRun = false } = {}) => {
        // Rows of it that are still here are out of date now. Its tabs load them
        // again once it is open.
        const giveUp = (): boolean => {
          if (get().loadedProjectId === projectId) set({ loadedProjectId: null });
          return false;
        };
        if (wasLeft(projectId)) return giveUp();
        // Capture a token before the await; a newer fetch (or a project switch)
        // bumps it, marking a late resolve here as stale so it never commits the
        // wrong project's entries or a stale `loadedProjectId`.
        const token = ++entriesFetchToken;
        const before = byId(get().loadedProjectId === projectId ? get().entries : []);
        const loaded = await runAction<StringStoreState, boolean>(
          set,
          async () => {
            const { rows: answer, version } = await readList(projectId);
            // Stale response guard: only commit when this is still the latest
            // fetch, and its project still the open one.
            if (wasLeft(projectId)) return giveUp();
            if (token !== entriesFetchToken) return false;
            listReadUpTo = { projectId, updatedAt: latestStamp(answer), version };
            // Rows can have been saved or deleted since this began, and the
            // answer may have been read before that. When the person has looked at
            // another project meanwhile, all of them are gone, but none is deleted.
            const areHere = get().loadedProjectId === projectId;
            const loaded = byId(get().entries);
            const entries = answer.flatMap((e) => {
              const was = areHere && before.get(e.id);
              if (!was) return e;
              const now = loaded.get(e.id);
              return now ? newest(now, e, was) : [];
            });
            if (afterRun) markRunResults(answer);
            noteTranslations(entries);
            set({ entries, loadedProjectId: projectId });
            return true;
          },
          { loading: true },
        );
        return loaded ?? false;
      },

      refreshChangedEntries: async (projectId) => {
        // A full load under way brings the changes along.
        if (get().loadedProjectId !== projectId || get().loading) return false;
        const token = entriesFetchToken;
        const last = listReadUpTo?.projectId === projectId ? listReadUpTo : null;
        const since = last?.updatedAt ?? 0;
        const { rows: answer, version } = await readList(projectId, `?changedSince=${since}`);
        // Dropped after a project switch, and when a full load has overtaken it.
        if (token !== entriesFetchToken || get().loadedProjectId !== projectId) return false;
        const loadAll = () => get().fetchEntries(projectId, { afterRun: true });
        if (last && last.version !== version) return loadAll();
        const incoming = byId(answer);
        const changed: StringEntry[] = [];
        const now = get().entries;
        const entries = now.flatMap((e) => {
          const next = incoming.get(e.id);
          incoming.delete(e.id);
          // It has left the project, unless it has come back since the answer.
          if (next?.orphanedAt != null) return e.updatedAt > next.updatedAt ? e : [];
          if (!next || next.updatedAt <= e.updatedAt) return e;
          changed.push(next);
          return next;
        });
        for (const [id, { orphanedAt }] of incoming) if (orphanedAt != null) incoming.delete(id);
        // A row the table does not know (imported elsewhere): only the full list
        // says where it belongs.
        if (incoming.size > 0) return loadAll();
        listReadUpTo = { projectId, updatedAt: latestStamp(answer, since), version };
        if (changed.length > 0) {
          markRunResults(changed);
          noteTranslations(changed);
        }
        if (changed.length > 0 || entries.length < now.length) set({ entries });
        return true;
      },

      fetchEntry: async (projectId, id, { afterRun = false } = {}) => {
        const before = get().entries;
        const entry = await apiRequest<StringEntry>(`/projects/${projectId}/strings/${id}`).catch(
          (err: unknown) => {
            if (isGone(err)) return null;
            throw err;
          },
        );
        if (!entry) {
          set(without(projectId, id));
          return;
        }
        if (afterRun) markRunResults([entry]);
        set(takeOver(projectId, [entry], before));
        postStringSync({ v: 1, projectId, upserted: [entry] });
      },

      updateEntry: async (projectId, id, partial, { over } = {}) => {
        const before = get().entries;
        const { translations } = partial;
        const { isCopy } = accessFor(useProjectStore.getState(), projectId);
        const shown = isCopy && before.find((e) => e.id === id)?.translations;
        const seen =
          shown &&
          translations &&
          noteSeen(projectId, id, translations, (language) => over ?? shown[language]?.text ?? '');
        const updated = await apiRequest<StringEntry>(`/projects/${projectId}/strings/${id}`, {
          method: 'PUT',
          body: JSON.stringify({ ...partial, ...(seen && { seen: seen.texts }) }),
        }).catch((err: unknown) => {
          // Somebody has deleted it.
          if (isGone(err)) set(without(projectId, id));
          throw err;
        });
        if (seen) seen.forget();
        noteTranslations([updated]);
        set(takeOver(projectId, [updated], before));
        postStringSync({ v: 1, projectId, upserted: [updated] });
      },

      setWarningsIgnored: async (projectId, id, language, warnings, ignored) => {
        const named = warnings.map(({ type, detail }) => ({ type, detail }));
        for (let i = 0; i < named.length; i += IGNORE_WARNINGS_CHUNK_SIZE) {
          const chunk = named.slice(i, i + IGNORE_WARNINGS_CHUNK_SIZE);
          const before = get().entries;
          const updated = await apiRequest<StringEntry>(
            `/projects/${projectId}/strings/${id}/ignored-warnings`,
            { method: 'PUT', body: JSON.stringify({ language, warnings: chunk, ignored }) },
          );
          set(takeOver(projectId, [updated], before));
          postStringSync({ v: 1, projectId, upserted: [updated] });
        }
      },

      changeCategory: async (projectId, id, category, change) => {
        const before = get().entries;
        const url = `/projects/${projectId}/strings/${id}/categories`;
        const onVaultLockedRetry = () => {};
        const updated = await (change === 'add'
          ? apiRequest<StringEntry>(url, {
              method: 'POST',
              body: JSON.stringify({ category }),
              onVaultLockedRetry,
            })
          : apiRequest<StringEntry>(`${url}?name=${encodeURIComponent(category)}`, {
              method: 'DELETE',
              onVaultLockedRetry,
            }));
        set(takeOver(projectId, [updated], before));
        postStringSync({ v: 1, projectId, upserted: [updated] });
      },

      deleteEntry: async (projectId, id) => {
        await apiRequest(`/projects/${projectId}/strings/${id}`, { method: 'DELETE' });
        set(without(projectId, id));
        postStringSync({ v: 1, projectId, deleted: [id] });
      },

      bulkUpdate: async (projectId, ids, partial, { afterRun = false, timestamps } = {}) => {
        // The server caps `ids` at 1000 per request (bulkUpdateSchema) — chunk
        // larger selections (e.g. "clear new flags" across a big CSV import)
        // into sequential PATCH requests rather than sending one oversized body
        // the server would reject outright. Each part is shown once it is saved.
        const echoed = new Set<string>();
        for (let i = 0; i < ids.length; i += BULK_UPDATE_CHUNK_SIZE) {
          const chunk = ids.slice(i, i + BULK_UPDATE_CHUNK_SIZE);
          const before = get().entries;
          const upserted = await apiRequest<StringEntry[]>(`/projects/${projectId}/strings`, {
            method: 'PATCH',
            body: JSON.stringify({
              ids: chunk,
              partial,
              ...(timestamps && {
                timestamps: Object.fromEntries(chunk.map((id) => [id, timestamps[id]])),
              }),
            }),
          });
          if (upserted.length === 0) continue;
          if (afterRun) markRunResults(upserted);
          noteTranslations(upserted);
          set(takeOver(projectId, upserted, before));
          postStringSync({ v: 1, projectId, upserted });
          for (const { id } of upserted) echoed.add(id);
        }
        // Surface a partially-applied bulk op: any requested id the server didn't
        // echo back keeps its stale local row, so a silent mismatch would
        // otherwise leave the table out of sync with the server without any
        // signal. Warn so it's diagnosable. With `timestamps`, that is as it should be.
        const missing = ids.filter((id) => !echoed.has(id));
        if (!timestamps && missing.length > 0) {
          console.warn(
            `bulkUpdate: server did not return ${missing.length} of ${ids.length} requested entr${
              missing.length === 1 ? 'y' : 'ies'
            }; their local rows are left unchanged`,
            missing,
          );
        }
        return echoed.size;
      },

      revealEntry: (revealEntryId, { once = false } = {}) =>
        set({ revealEntryId, revealOnce: once }),
      setFilter: (patch) => {
        set((s) => ({ filters: { ...s.filters, ...patch } }));
      },

      getFilteredEntries: () => {
        const { entries, filters } = get();
        return filterEntries(entries, filters);
      },
    }),
    {
      name: scoped('translator-string-filters'),
      // Persist every filter key (including any added later to EntryFilters)
      // except the two intentionally reset on reload, rather than hand-listing
      // each persisted key — which silently drops new keys until someone
      // remembers to extend this object.
      partialize: (s) => ({
        filters: {
          ...s.filters,
          // activeLanguages is synced from the active project, never persisted.
          activeLanguages: [],
          // runId is a transient, project-scoped filter — never persist a stale
          // run id that would hide every entry after a reload.
          runId: '',
        },
      }),
      // zustand's default merge is a SHALLOW `{ ...currentState, ...persistedState }`.
      // Since `filters` is itself a single persisted key, that would wholesale-replace
      // the fresh `filters` object with whatever was saved — so a blob written before
      // some EntryFilters field existed (e.g. `glossaryIds`) rehydrates with that field
      // simply absent (`undefined`, not `[]`), and unguarded reads like
      // `filters.glossaryIds.length` in StringTableFilters.tsx throw on first render.
      // Merge `filters` one level deeper so any key missing from an older persisted
      // blob falls back to its fresh default instead of disappearing.
      merge: (persistedState, currentState) => {
        const persisted = persistedState as Partial<StringStoreState> | undefined;
        return {
          ...currentState,
          ...persisted,
          filters: { ...currentState.filters, ...persisted?.filters },
        };
      },
    },
  ),
);

/**
 * Apply a change made in another tab: patch rows already loaded for the same
 * project (unknown ids are not added) and drop deleted ones. An upsert older
 * than the loaded row (`updatedAt`) is skipped; when nothing matches, the
 * state is left untouched.
 */
export function applyRemoteStringSync(msg: StringSyncMessage): void {
  const { loadedProjectId } = useStringStore.getState();
  if (msg.projectId !== loadedProjectId) return;
  const upserts = new Map((msg.upserted ?? []).map((e) => [e.id, e]));
  const deleted = new Set(msg.deleted ?? []);
  if (upserts.size === 0 && deleted.size === 0) return;
  useStringStore.setState((s) => {
    let changed = false;
    const entries: StringEntry[] = [];
    for (const e of s.entries) {
      if (deleted.has(e.id)) {
        changed = true;
        continue;
      }
      const incoming = upserts.get(e.id);
      if (incoming && !(incoming.updatedAt < e.updatedAt)) {
        changed = true;
        entries.push(incoming);
      } else {
        entries.push(e);
      }
    }
    return changed ? { entries } : s;
  });
}

onStringSync(applyRemoteStringSync);
