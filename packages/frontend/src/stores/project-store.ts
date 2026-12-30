import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Project } from '@zercade-dev/narn-shared';
import { apiRequest } from '../hooks/use-api.js';
import { isSameData } from '../lib/same-data.js';
import { runAction } from './store-helpers.js';
import { CollabApiError, getNickname, listSharedProjects } from '../lib/collab-api.js';
import { scoped, sharedKeyId } from '../lib/shared-project.js';

/**
 * A project's collaboration access for the CURRENT user. Mirrors the
 * server's `GET /api/projects` `access` map entries
 * (`packages/server/src/routes/projects.ts`).
 */
export interface ProjectAccessInfo {
  role: 'owner' | 'collaborator';
  /** Languages this member may write. Ignored (and empty) for owners. */
  writableLanguages: string[];
  /** True once a project has ever had more than one member (owner-only signal). */
  sharedEver: boolean;
  /** The project is a copy of one in the web version. Only the local version has these. */
  isCopy?: boolean;
}

/**
 * The default-owner rule (Global Constraints): a project with no access
 * entry — local/open-core mode, or a fetch race before `access` populates —
 * behaves exactly as full, unshared ownership.
 */
export const DEFAULT_ACCESS: ProjectAccessInfo = {
  role: 'owner',
  writableLanguages: [],
  sharedEver: false,
};

/**
 * Pure lookup: the caller's access to `projectId`, defaulting to
 * {@link DEFAULT_ACCESS} when `projectId` is null/absent from `state.access`.
 * Takes a minimal state shape (not the full store) so it's usable both from
 * `useProjectStore.getState()` and directly in components/tests.
 */
export function accessFor(
  state: { access: Record<string, ProjectAccessInfo> },
  projectId: string | null,
): ProjectAccessInfo {
  if (!projectId) return DEFAULT_ACCESS;
  return state.access[projectId] ?? DEFAULT_ACCESS;
}

/** What somebody else can change about a project. */
const LIVE_FIELDS = ['name', 'activeLanguages', 'categoryDescriptions', 'stageDetails'] as const;

/** `project` with what somebody else has changed about it, or itself when that is nothing. */
function withChangesByOthers(project: Project, answer: Project): Project {
  const changed = LIVE_FIELDS.filter((field) => !isSameData(project[field], answer[field]));
  if (changed.length === 0) return project;
  return { ...project, ...Object.fromEntries(changed.map((field) => [field, answer[field]])) };
}

/** The list can know a new project before the answer to its creation is there. */
const withNewProject = (projects: Project[], project: Project): Project[] => [
  ...projects.filter((p) => p.id !== project.id),
  project,
];

/** The look at the projects that is on its way, and whether one more has to follow. */
let lookingAtProjects: Promise<void> | null = null;
let lookAgain = false;

interface ProjectListResponse {
  projects: Project[];
  activeId: string | null;
  access?: Record<string, ProjectAccessInfo>;
  selfUserId?: string | null;
}

interface ProjectStore {
  projects: Project[];
  activeProjectId: string | null;
  loading: boolean;
  /** True once a project-list fetch has succeeded (even with an empty list). Not persisted. */
  loaded: boolean;
  error: string | null;
  /** Per-project access for the current user; refetch-derived, not persisted. */
  access: Record<string, ProjectAccessInfo>;
  /** Owner display nickname per shared project id; refetch-derived, not persisted. */
  ownerNicknames: Record<string, string | null>;
  /** The current user's own id (cloud mode), or `null` (local/open-core, or before first fetch). */
  selfUserId: string | null;
  /**
   * The current user's own claimed nickname (cloud mode), or `null` when
   * unclaimed / local/open-core / before first fetch. Refetch-derived, not
   * persisted — mirrors `ownerNicknames`/`selfUserId` above.
   */
  selfNickname: string | null;

  fetchProjects: () => Promise<void>;
  /**
   * Looks for projects that were added, changed or deleted elsewhere, without a
   * loading state or an error. Of a known project it takes over only what this
   * person may do there and what somebody else can change, because some pages
   * save the rest with a delay. The open project stays even when it is gone.
   * `hasChanged` means that something has changed just now, which a look already
   * on its way may miss.
   */
  refreshProjects: (hasChanged?: boolean) => Promise<void>;
  createProject: (
    name: string,
    sourceLanguage: string,
    activeLanguages: string[],
    icon?: string,
  ) => Promise<Project>;
  updateProject: (id: string, partial: Partial<Project>) => Promise<void>;
  deleteProject: (id: string) => Promise<void>;
  /** Takes a project that the server has deleted off the list, and closes it. */
  forgetProject: (id: string) => void;
  duplicateProject: (id: string) => Promise<Project>;
  activateProject: (id: string) => Promise<void>;
  /**
   * Client-only active-project set, used by URL sync to apply ?project
   * synchronously (so URL canonicalization doesn't race the server round-trip).
   * Persisted by the store's persist middleware; does NOT call the server.
   * Explicit user switches still go through `activateProject` (client + server).
   */
  setActiveProjectId: (id: string | null) => void;
  updateLanguages: (
    id: string,
    activeLanguages: string[],
    sourceLanguage?: string,
  ) => Promise<void>;
  getActiveProject: () => Project | undefined;
  /**
   * Owner-only toggle (manual-edit-audit feature): PATCHes
   * `/projects/:id/manual-edit-audit` and applies the server's echoed
   * `enabled` value to the project's `manualEditAuditEnabled` field in place.
   */
  setManualEditAuditEnabled: (id: string, enabled: boolean) => Promise<void>;
  /**
   * Fetches the owner display nickname for every project the current user
   * collaborates on (via `listSharedProjects()`) and merges the result into
   * `ownerNicknames`. Swallows (and logs) `CollabApiError` rather than
   * surfacing a store error — open-core servers 404 this cloud-only route,
   * and a missing nickname map is a cosmetic gap, not a failure worth
   * blocking on.
   */
  loadSharedProjectNicknames: () => Promise<void>;
  /**
   * Fetches the current user's own claimed nickname (via `getNickname()`)
   * and sets `selfNickname`. Swallows (and logs) `CollabApiError` the same
   * way `loadSharedProjectNicknames` does — open-core servers 404 this
   * cloud-only route, and a missing self-nickname is a cosmetic gap (the
   * `displayName` helper falls back to `me`), not a failure worth blocking on.
   */
  loadSelfNickname: () => Promise<void>;
}

export const useProjectStore = create<ProjectStore>()(
  persist(
    (set, get) => ({
      projects: [],
      activeProjectId: null,
      loading: false,
      loaded: false,
      error: null,
      access: {},
      ownerNicknames: {},
      selfUserId: null,
      selfNickname: null,

      fetchProjects: async () => {
        await runAction<ProjectStore, void>(
          set,
          async () => {
            const data = await apiRequest<ProjectListResponse>('/projects');
            set((s) => ({
              projects: data.projects,
              loaded: true,
              // Adopt the server's active id only on the *initial* load (no client
              // active project chosen yet). On later fetches keep the current
              // client active id, so Back/Forward navigation (which sets the
              // active id client-side) isn't snapped back to a stale project by a
              // refetch re-imposing the server's value.
              // A shared project is the only one there is.
              activeProjectId: sharedKeyId
                ? (data.projects[0]?.id ?? null)
                : (s.activeProjectId ?? data.activeId),
              access: data.access ?? {},
              selfUserId: data.selfUserId ?? null,
            }));
          },
          { loading: true },
        );
      },

      refreshProjects: (hasChanged = false) => {
        if (lookingAtProjects) {
          lookAgain ||= hasChanged;
          return lookingAtProjects;
        }
        const look = async (): Promise<void> => {
          const { projects: shown, loaded, loading } = get();
          if (!loaded || loading) return;
          const answer = await apiRequest<ProjectListResponse>('/projects');
          const before = new Map(shown.map((p) => [p.id, p]));
          const incoming = new Map(answer.projects.map((p) => [p.id, p]));
          const { projects, activeProjectId, access } = get();
          const next = projects.flatMap((p) => {
            const now = incoming.get(p.id);
            incoming.delete(p.id);
            // Created or saved here since the request: the answer may be older.
            if (before.get(p.id) !== p) return p;
            if (now) return withChangesByOthers(p, now);
            return p.id === activeProjectId ? p : [];
          });
          // One that was there before the request has been deleted here since.
          const added = [...incoming.values()].filter((p) => !before.has(p.id));
          next.push(...added);
          const newAccess = Object.entries(answer.access ?? {}).filter(
            ([id, own]) => next.some((p) => p.id === id) && !isSameData(own, access[id]),
          );
          const isSame = next.length === projects.length && next.every((p, i) => p === projects[i]);
          if (isSame && newAccess.length === 0) return;
          set({
            projects: isSame ? projects : next,
            access:
              newAccess.length === 0 ? access : { ...access, ...Object.fromEntries(newAccess) },
          });
        };
        lookingAtProjects = (async () => {
          do {
            lookAgain = false;
            // Nobody has asked for this look, so nobody is told that it failed.
            await look().catch(() => {});
          } while (lookAgain);
        })().finally(() => {
          lookingAtProjects = null;
        });
        return lookingAtProjects;
      },

      createProject: async (name, sourceLanguage, activeLanguages, icon) => {
        const project = await apiRequest<Project>('/projects', {
          method: 'POST',
          body: JSON.stringify({ name, sourceLanguage, activeLanguages, icon }),
        });
        set((s) => ({ projects: withNewProject(s.projects, project) }));
        return project;
      },

      updateProject: async (id, partial) => {
        const updated = await apiRequest<Project>(`/projects/${id}`, {
          method: 'PUT',
          body: JSON.stringify(partial),
        });
        set((s) => ({
          projects: s.projects.map((p) => (p.id === id ? updated : p)),
        }));
      },

      deleteProject: async (id) => {
        await apiRequest(`/projects/${id}`, { method: 'DELETE' });
        get().forgetProject(id);
      },

      forgetProject: (id) =>
        set((s) => ({
          projects: s.projects.filter((p) => p.id !== id),
          activeProjectId: s.activeProjectId === id ? null : s.activeProjectId,
        })),

      duplicateProject: async (id) => {
        const project = await apiRequest<Project>(`/projects/${id}/duplicate`, {
          method: 'POST',
        });
        set((s) => ({ projects: withNewProject(s.projects, project) }));
        return project;
      },

      activateProject: async (id) => {
        await apiRequest(`/projects/${id}/activate`, { method: 'POST' });
        set({ activeProjectId: id });
      },

      setActiveProjectId: (id) => set({ activeProjectId: id }),

      updateLanguages: async (id, activeLanguages, sourceLanguage) => {
        const updated = await apiRequest<Project>(`/projects/${id}/languages`, {
          method: 'PUT',
          body: JSON.stringify({ activeLanguages, sourceLanguage }),
        });
        set((s) => ({
          projects: s.projects.map((p) => (p.id === id ? updated : p)),
        }));
      },

      getActiveProject: () => {
        const { projects, activeProjectId } = get();
        return projects.find((p) => p.id === activeProjectId);
      },

      setManualEditAuditEnabled: async (id, enabled) => {
        const result = await apiRequest<{ enabled: boolean }>(`/projects/${id}/manual-edit-audit`, {
          method: 'PATCH',
          body: JSON.stringify({ enabled }),
        });
        set((s) => ({
          projects: s.projects.map((p) =>
            p.id === id ? { ...p, manualEditAuditEnabled: result.enabled } : p,
          ),
        }));
      },

      loadSharedProjectNicknames: async () => {
        try {
          const shared = await listSharedProjects();
          set((s) => ({
            ownerNicknames: {
              ...s.ownerNicknames,
              ...Object.fromEntries(shared.map((p) => [p.projectId, p.ownerNickname])),
            },
          }));
        } catch (err) {
          if (!(err instanceof CollabApiError)) throw err;
          // Open-core (no cloud collab surface) 404s here, and any other
          // collab-layer failure is a nice-to-have miss, not worth a store
          // error — see the interface doc above.
          console.error('[project-store] loadSharedProjectNicknames failed:', err.code);
        }
      },

      loadSelfNickname: async () => {
        try {
          const nickname = await getNickname();
          set({ selfNickname: nickname });
        } catch (err) {
          if (!(err instanceof CollabApiError)) throw err;
          console.error('[project-store] loadSelfNickname failed:', err.code);
        }
      },
    }),
    {
      name: scoped('translator-project-store'),
      partialize: (s) => ({ activeProjectId: s.activeProjectId }),
    },
  ),
);
