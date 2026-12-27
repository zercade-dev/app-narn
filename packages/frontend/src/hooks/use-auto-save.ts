import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

export type AutoSaveStatus = 'idle' | 'saving' | 'saved' | 'error';

export interface UseAutoSaveOptions<T> {
  save: (value: T) => Promise<void>;
  debounceMs?: number;
}

export interface UseAutoSave<T> {
  status: AutoSaveStatus;
  error: string | null;
  /** The newest edit is not saved yet: it is waiting, on its way, or its save failed. */
  unsaved: boolean;
  schedule: (value: T) => void;
  flush: () => Promise<void>;
}

/** How long a save waits for the one before it. A request that gets no answer gives up earlier. */
const MAX_WAIT_MS = 60_000;

export function useAutoSave<T>({ save, debounceMs = 600 }: UseAutoSaveOptions<T>): UseAutoSave<T> {
  const [status, setStatus] = useState<AutoSaveStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [unsaved, setUnsaved] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // An edit keeps the `save` it was made with: when it is due, another project may be open.
  const pending = useRef<{ value: T; save: (value: T) => Promise<void> } | null>(null);
  const lastRun = useRef<Promise<void>>(Promise.resolve());
  // Keep the latest `save` without re-creating `run`/`schedule` every render —
  // callers typically pass an inline closure. Synced in a layout effect (not
  // during render — react-hooks/refs forbids mutating a ref while rendering),
  // which still runs synchronously after commit and before any event/effect
  // that could call `schedule`/`flush`.
  const saveRef = useRef(save);
  useLayoutEffect(() => {
    saveRef.current = save;
  });

  const run = useCallback((): Promise<void> => {
    const edit = pending.current;
    if (!edit) return Promise.resolve();
    pending.current = null;
    // One save at a time, so the server gets the edits in the order they were made.
    // One that never ends (a reload that stalls halfway) must not hold up the rest for good.
    const waitedLongEnough = new Promise<void>((resolve) => setTimeout(resolve, MAX_WAIT_MS));
    const thisRun = Promise.race([lastRun.current, waitedLongEnough]).then(async () => {
      setStatus('saving');
      setError(null);
      try {
        await edit.save(edit.value);
        setStatus('saved');
        if (!pending.current && lastRun.current === thisRun) setUnsaved(false);
      } catch (e) {
        // Keep the caller's edited value; the next edit saves it too. A 423 still
        // propagates via apiRequest's own vault-unlock handling before reaching here.
        setError(e instanceof Error ? e.message : String(e));
        setStatus('error');
      }
    });
    lastRun.current = thisRun;
    return thisRun;
  }, []);

  const schedule = useCallback(
    (value: T) => {
      pending.current = { value, save: saveRef.current };
      setUnsaved(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        void run();
      }, debounceMs);
    },
    [run, debounceMs],
  );

  const flush = useCallback(async () => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    await run();
  }, [run]);

  // Leaving the view must not drop an edit that is still waiting.
  useEffect(() => () => void flush(), [flush]);

  return { status, error, unsaved, schedule, flush };
}
