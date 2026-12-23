import { useCallback, useState } from 'react';
import { create } from 'zustand';
import { isFinishedRunStatus } from '../lib/run-kind.js';
import { useRunStore } from '../stores/run-store.js';

/** `view:projectId` to the run started there last. The views themselves are unmounted on leaving. */
export const useStartedRuns = create<Record<string, string | null>>(() => ({}));

/**
 * The run started in this view of the project, until the view sets it to null,
 * also when the person leaves the view or the project and comes back.
 *
 * After coming back it is null until the run list shows that the run still goes
 * on: one that has ended in the meantime is not brought up again.
 */
export function useStartedRun(
  view: 'strings' | 'compare',
  projectId: string | null,
): [runId: string | null, setRunId: (runId: string | null, ofProject?: string | null) => void] {
  const started = useStartedRuns((s) => s[`${view}:${projectId}`] ?? null);
  const goesOn = useRunStore((s) =>
    s.runs?.some((r) => r.runId === started && !isFinishedRunStatus(r.status)),
  );
  const [followed, setFollowed] = useState<string | null>(null);
  const runId = started === followed || goesOn ? started : null;
  if (runId !== followed) setFollowed(runId);

  const setRunId = useCallback(
    (next: string | null, ofProject = projectId) => {
      useStartedRuns.setState({ [`${view}:${ofProject}`]: next });
      setFollowed(next);
    },
    [view, projectId],
  );
  return [runId, setRunId];
}
