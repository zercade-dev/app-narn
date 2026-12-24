/**
 * Keeps the rows of the open project up to date.
 *
 * While a run fills them, every update of the run store (its poll, or a progress
 * event) asks the string store for the rows that changed. When the last active
 * run has ended, the whole list is loaded once, so the table is exactly what the
 * server has. What others save, people and their agents, is looked for every 15
 * seconds, and at once when the person comes back to the tab: the runs of the open
 * project, and its rows if they are loaded. When the person opens another project,
 * the rows leave with theirs.
 *
 * The list of projects is looked at when the person comes back and when an agent
 * has saved something.
 *
 * Started once from App.tsx, not on import and not by the tables: whichever
 * view is open, there is one list to keep up to date.
 */
import { create } from 'zustand';
import { RunStatusCode, type RunStatus } from '@zercade-dev/narn-shared';
import { isChatRun, isFinishedRunStatus, isRunActive, isWaitingForQuota } from '../lib/run-kind.js';
import { wasLeft } from './open-project.js';
import { useProjectStore } from './project-store.js';
import { useRunStore, type RunProgressEvent } from './run-store.js';
import { useStringStore } from './string-store.js';

/** The pause after a request is at least this long ... */
const MIN_PAUSE_MS = 500;
/** ... and this many times what the request took, to go easy on a slow server ... */
const PAUSE_PER_DURATION = 4;
/** ... but no longer than this: a computer that slept took hours over its last one. */
const MAX_PAUSE_MS = 10_000;
/** The check result of a cancelled run's last text can be stored after the run has ended. */
const LATE_RESULT_MS = 1500;
/** What failed, or was not found, is tried again after this long. */
const RETRY_MS = 10_000;
/** What others save shows up after this long. */
const LOOK_EVERY_MS = 15_000;

const NO_RUNS: ReadonlySet<string> = new Set();

/**
 * The runs of the open project that can still fill cells: those that go on, and
 * one that is complete or waits for free quota until the rows with its last
 * texts are there.
 */
export const useFillingRuns = create<{ runIds: ReadonlySet<string> }>(() => ({ runIds: NO_RUNS }));

type Wanted = 'changes' | 'all';

/** What is known of the open project, and wanted for it. Each project starts afresh. */
interface Following {
  readonly projectId: string;
  runActive: boolean;
  /** Its runs that go on, one paused by hand too. */
  going: readonly string[];
  /** Its runs that have come to a stop, while the rows may lack their last texts. */
  stopped: Set<string>;
  /** Its runs that are not active, as last seen; null until the first look at its list. */
  ended: ReadonlyMap<string, RunStatus> | null;
  wanted: Wanted | null;
  busy: boolean;
  /** A slow answer holds up the next refresh, but not the full load at the end. */
  notBefore: Record<Wanted, number>;
}

/** The project whose rows are loaded, or null while another one is being opened. */
function openProjectId(): string | null {
  const { loadedProjectId } = useStringStore.getState();
  return loadedProjectId === useProjectStore.getState().activeProjectId ? loadedProjectId : null;
}

/** Start keeping the rows of the open project up to date. Returns the function that stops it. */
export function startLiveEntries(): () => void {
  let open: Following | null = null;
  /** The looks at the open project, and whether its run list is on its way for one. */
  let looks: { readonly projectId: string; busy: boolean } | null = null;
  let lastRuns: unknown;
  let nextTimer: ReturnType<typeof setTimeout> | undefined;
  let lateTimer: ReturnType<typeof setTimeout> | undefined;
  let lookTimer: ReturnType<typeof setTimeout> | undefined;

  const updateFillingRuns = (): void => {
    const runIds = new Set(open ? [...open.going, ...open.stopped] : NO_RUNS);
    const before = useFillingRuns.getState().runIds;
    if (runIds.size === before.size && [...runIds].every((id) => before.has(id))) return;
    useFillingRuns.setState({ runIds });
  };

  const next = async (): Promise<void> => {
    clearTimeout(nextTimer);
    const mine = open;
    if (!mine || mine.busy || !mine.wanted || document.visibilityState === 'hidden') return;
    const { projectId, wanted } = mine;
    const pause = mine.notBefore[wanted] - Date.now();
    // Longer than any pause: the clock was set back.
    if (pause > 0 && pause <= MAX_PAUSE_MS) {
      nextTimer = setTimeout(() => void next(), pause);
      return;
    }
    const { fetchEntries, refreshChangedEntries } = useStringStore.getState();
    mine.wanted = null;
    mine.busy = true;
    const stopped = [...mine.stopped];
    const began = Date.now();
    let inTheRows = false;
    let failed: boolean;
    try {
      inTheRows =
        wanted === 'all'
          ? await fetchEntries(projectId, { afterRun: true })
          : await refreshChangedEntries(projectId);
      // A full load does not reject, it says so in the state.
      failed = !inTheRows && useStringStore.getState().error !== null;
    } catch {
      failed = true;
    }
    mine.busy = false;
    const now = Date.now();
    const slow = Math.min(MAX_PAUSE_MS, PAUSE_PER_DURATION * (now - began));
    mine.notBefore = { changes: now + Math.max(MIN_PAUSE_MS, slow), all: now + MIN_PAUSE_MS };
    if (inTheRows) {
      for (const runId of stopped) mine.stopped.delete(runId);
      updateFillingRuns();
    } else if (!failed) {
      // Another load was faster, and it may still be on its way.
      mine.wanted ??= 'changes';
    } else if (mine === open && wanted === 'all') {
      // The next look asks for the changes again, but nothing else for all rows.
      askLater('all', RETRY_MS);
    }
    void next();
  };

  const ask = (what: Wanted): void => {
    if (open && open.wanted !== 'all') open.wanted = what;
    void next();
  };

  const askLater = (what: Wanted, ms: number): void => {
    clearTimeout(lateTimer);
    lateTimer = setTimeout(() => ask(what), ms);
  };

  const lookAtProjects = (hasChanged?: boolean): void => {
    // A hidden tab looks once it is visible again.
    if (document.visibilityState === 'hidden') return;
    void useProjectStore.getState().refreshProjects(hasChanged);
  };

  /**
   * One look at what others have saved. An edit by hand is in no run, and
   * collaborators don't see the runs of others, so the rows are asked for
   * whatever the run list says.
   */
  const look = async (): Promise<void> => {
    clearTimeout(lookTimer);
    const mine = looks;
    if (!mine || mine.busy || document.visibilityState === 'hidden') return;
    const { pollingProjectId, fetchRuns } = useRunStore.getState();
    // The poll brings the list by itself.
    if (pollingProjectId !== mine.projectId) {
      mine.busy = true;
      await fetchRuns(mine.projectId);
      mine.busy = false;
      if (mine !== looks) return;
    }
    // While a run is active, every list asks for the rows. One request is enough.
    if (open && !open.runActive && !open.busy && !open.wanted) ask('changes');
    lookTimer = setTimeout(() => void look(), LOOK_EVERY_MS);
  };

  const onProject = (): void => {
    const projectId = useProjectStore.getState().activeProjectId;
    if (projectId === (looks?.projectId ?? null)) return;
    looks = projectId === null ? null : { projectId, busy: false };
    clearTimeout(lookTimer);
    lookTimer = setTimeout(() => void look(), LOOK_EVERY_MS);
  };

  /**
   * Otherwise the next project would show the rows of this one, and save what is done
   * to them, until its own are loaded, or for good when that fails.
   */
  const onLeave = (): void => {
    const { loadedProjectId } = useStringStore.getState();
    if (loadedProjectId === null || !wasLeft(loadedProjectId)) return;
    useStringStore.setState({ entries: [], loadedProjectId: null });
  };

  const onOpen = (): void => {
    const projectId = openProjectId();
    if (projectId === (open?.projectId ?? null)) return;
    clearTimeout(lateTimer);
    open = null;
    updateFillingRuns();
    if (projectId === null) return;
    open = {
      projectId,
      runActive: false,
      going: [],
      stopped: new Set(),
      ended: null,
      wanted: null,
      busy: false,
      notBefore: { changes: 0, all: 0 },
    };
    // Nothing else may be polling (Simple mode, the phone), and the run may
    // have been started in another window.
    void useRunStore.getState().fetchRuns(projectId);
  };

  const onRuns = (): void => {
    const { runs, loading } = useRunStore.getState();
    if (runs === lastRuns) return;
    lastRuns = runs;
    const mine = open;
    if (!mine) return;
    const own = runs.filter((r) => r.projectId === mine.projectId);
    const before = mine.ended;
    // The list still holds the runs of the project before this one, or it is
    // empty because this one's is on its way.
    if (own.length === 0 && (runs.length > 0 || loading)) return;
    const writing = own.filter((r) => !isChatRun(r));
    const over = writing.filter((r) => !isRunActive(r));
    // Not "was active before": a short run can be over when it is first listed,
    // and one that is tried again keeps its id.
    const changed = over.filter((r) => {
      const was = before?.get(r.runId);
      return (
        r.status !== was?.status ||
        r.completed !== was.completed ||
        r.failed !== was.failed ||
        r.reverted !== was.reverted
      );
    });
    // An agent's run looks finished from the start and grows with every save.
    const stopped = changed.filter((r) => r.kind !== 'agent' && !r.reverted);
    mine.ended = new Map(over.map((r) => [r.runId, r]));
    mine.runActive = over.length < writing.length;
    mine.going = writing
      .filter((r) => !isFinishedRunStatus(r.status) && !isWaitingForQuota(r))
      .map((r) => r.runId);
    if (before !== null) {
      for (const { runId, status } of stopped) {
        // A paused one may turn out to wait for quota: the list says so later.
        if (status === RunStatusCode.Completed || status === RunStatusCode.Paused) {
          mine.stopped.add(runId);
        } else {
          mine.stopped.delete(runId);
        }
      }
    }
    updateFillingRuns();
    // On the first look, it may have been at work before the rows were asked for.
    if (changed.some((r) => r.kind === 'agent')) lookAtProjects(true);
    if (mine.runActive || before === null) {
      // The first look also catches what was stored while the rows were loading.
      if (writing.length > 0) ask('changes');
      return;
    }
    if (changed.length === 0) return;
    const paused = RunStatusCode.Paused;
    if (stopped.every((r) => r.status === paused && before.get(r.runId)?.status === paused)) {
      // An agent saved something, a run was undone, or the texts that were on
      // their way when a run was paused are stored now.
      ask('changes');
    } else {
      ask('all');
      askLater('changes', LATE_RESULT_MS);
    }
  };

  const onVisibility = (): void => {
    if (open?.runActive) ask('changes');
    else void next();
    onFocus();
  };
  const onFocus = (): void => {
    lookAtProjects();
    void look();
  };

  const unsubscribe = [
    useProjectStore.subscribe(onLeave),
    useProjectStore.subscribe(onProject),
    useStringStore.subscribe(onOpen),
    useProjectStore.subscribe(onOpen),
    useRunStore.subscribe(onRuns),
  ];
  document.addEventListener('visibilitychange', onVisibility);
  globalThis.addEventListener('focus', onFocus);
  onProject();
  onOpen();

  return () => {
    for (const off of unsubscribe) off();
    document.removeEventListener('visibilitychange', onVisibility);
    globalThis.removeEventListener('focus', onFocus);
    clearTimeout(nextTimer);
    clearTimeout(lateTimer);
    clearTimeout(lookTimer);
    open = null;
    looks = null;
    updateFillingRuns();
  };
}

const lookedFor = new Set<string>();

/**
 * A progress event can name a run the list does not hold yet, for example one
 * started in another window. Loading the list starts following it.
 */
export function followUnlistedRun({ runId, projectId }: RunProgressEvent): void {
  const { runs, fetchRuns } = useRunStore.getState();
  if (projectId !== useProjectStore.getState().activeProjectId || lookedFor.has(runId)) return;
  if (runs.some((r) => r.runId === runId)) return;
  lookedFor.add(runId);
  setTimeout(() => lookedFor.delete(runId), RETRY_MS);
  void fetchRuns(projectId);
}
