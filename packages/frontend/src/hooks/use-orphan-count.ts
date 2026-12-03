import { useEffect, useState } from 'react';
import { apiRequest } from './use-api.js';
import { ORPHANS_CHANGED_EVENT } from '../lib/orphan-events.js';

/**
 * How many orphans the project holds, for a badge. Refetches whenever that
 * project's orphans change. 0 for no project and until the project's first
 * count arrives, including when that first request fails; a failed refetch
 * keeps the last count. Failures never toast.
 */
export function useOrphanCount(projectId: string | null): number {
  const [result, setResult] = useState<{ projectId: string; count: number } | null>(null);

  useEffect(() => {
    if (!projectId) return;
    let live = true;
    // Requests can finish out of order; only the latest one may set the count.
    let latest = 0;
    const load = () => {
      const request = ++latest;
      apiRequest<{ count: number }>(`/projects/${projectId}/orphans/count`)
        .then(({ count }) => {
          if (live && request === latest) setResult({ projectId, count });
        })
        .catch(() => {});
    };
    const onChanged = (e: Event) => {
      if ((e as CustomEvent<string>).detail === projectId) load();
    };
    load();
    globalThis.addEventListener(ORPHANS_CHANGED_EVENT, onChanged);
    return () => {
      live = false;
      globalThis.removeEventListener(ORPHANS_CHANGED_EVENT, onChanged);
    };
  }, [projectId]);

  return result && result.projectId === projectId ? result.count : 0;
}
