/**
 * Keeps the rows of the open project up to date while a run fills them.
 *
 * Every update of the run store (its poll, or a progress event) that shows an
 * active run asks the string store for the rows that changed. When the last
 * active run has ended, the whole list is loaded once, so the table is exactly
 * what the server has.
 *
 * Started once from App.tsx, not on import and not by the tables: whichever
 * view is open, there is one list to keep up to date.
 */
import { isChatRun, isRunActive } from '../lib/run-kind.js';
import { useProjectStore } from './project-store.js';
import { useRunStore, type RunProgressEvent } from './run-store.js';
import { useStringStore } from './string-store.js';

/** The pause after a request is at least this long ... */
const MIN_PAUSE_MS = 500;
/** ... and this many times what the request took, to go easy on a slow server. */
const PAUSE_PER_DURATION = 4;
/** The check result of a cancelled run's last text can be stored after the run has ended. */
const LATE_RESULT_MS = 1500;

/** The project whose rows are loaded, or null while another one is being opened. */
function openProjectId(): string | null {
  const { loadedProjectId } = useStringStore.getState();
  return loadedProjectId === useProjectStore.getState().activeProjectId ? loadedProjectId : null;
}

/** Start following the runs of the open project. Returns the function that stops it. */
export function startLiveEntries(): () => void {
  let openId: string | null = null;
  let lastRuns: unknown;
  let runActive = false;
  /** Runs of the open project that have ended; null until the first look at its list. */
  let ended: ReadonlySet<string> | null = null;
  let wanted: 'changes' | 'all' | null = null;
  let busy = false;
  let notBefore = 0;
  let nextTimer: ReturnType<typeof setTimeout> | undefined;
  let lateTimer: ReturnType<typeof setTimeout> | undefined;

  const next = async (): Promise<void> => {
    clearTimeout(nextTimer);
    if (busy || wanted === null || openId === null || document.visibilityState === 'hidden') return;
    const pause = notBefore - Date.now();
    if (pause > 0) {
      nextTimer = setTimeout(() => void next(), pause);
      return;
    }
    const { fetchEntries, refreshChangedEntries } = useStringStore.getState();
    const all = wanted === 'all';
    wanted = null;
    busy = true;
    const began = Date.now();
    try {
      await (all ? fetchEntries(openId, { afterRun: true }) : refreshChangedEntries(openId));
    } catch {
      // The next request brings what this one should have.
    }
    busy = false;
    const now = Date.now();
    notBefore = now + Math.max(MIN_PAUSE_MS, PAUSE_PER_DURATION * (now - began));
    void next();
  };

  const ask = (what: 'changes' | 'all'): void => {
    if (wanted !== 'all') wanted = what;
    void next();
  };

  const onOpen = (): void => {
    const id = openProjectId();
    if (id === openId) return;
    openId = id;
    runActive = false;
    ended = null;
    wanted = null;
    clearTimeout(lateTimer);
    // Nothing else may be polling (Simple mode, the phone), and the run may
    // have been started in another window.
    if (id !== null) void useRunStore.getState().fetchRuns(id);
  };

  const onRuns = (): void => {
    const { runs } = useRunStore.getState();
    if (runs === lastRuns) return;
    lastRuns = runs;
    const own = runs.filter((r) => r.projectId === openId);
    // While the poll moves to another project, the list still holds the runs of
    // the old one, or is empty for a moment.
    if (openId === null || (own.length === 0 && (runs.length > 0 || ended !== null))) return;
    const mine = own.filter((r) => !isChatRun(r));
    const before = ended;
    ended = new Set(mine.filter((r) => !isRunActive(r)).map((r) => r.runId));
    runActive = ended.size < mine.length;
    if (runActive || (before === null && mine.length > 0)) {
      // The first look also catches what was stored while the rows were loading.
      ask('changes');
    } else if (before !== null && [...ended].some((id) => !before.has(id))) {
      // Not "was active before": a short run can be over when it is first listed.
      ask('all');
      clearTimeout(lateTimer);
      lateTimer = setTimeout(() => ask('changes'), LATE_RESULT_MS);
    }
  };

  const onVisibility = (): void => {
    if (runActive) ask('changes');
    else void next();
  };

  const unsubscribe = [
    useStringStore.subscribe(onOpen),
    useProjectStore.subscribe(onOpen),
    useRunStore.subscribe(onRuns),
  ];
  document.addEventListener('visibilitychange', onVisibility);
  onOpen();

  return () => {
    for (const off of unsubscribe) off();
    document.removeEventListener('visibilitychange', onVisibility);
    clearTimeout(nextTimer);
    clearTimeout(lateTimer);
    openId = null;
  };
}

const lookedFor = new Set<string>();

/**
 * A progress event can name a run the list does not hold yet, for example one
 * started in another window. Loading the list once starts following it.
 */
export function followUnlistedRun({ runId, projectId }: RunProgressEvent): void {
  const { runs, fetchRuns } = useRunStore.getState();
  if (projectId !== openProjectId() || lookedFor.has(runId)) return;
  if (runs.some((r) => r.runId === runId)) return;
  lookedFor.add(runId);
  void fetchRuns(projectId);
}
