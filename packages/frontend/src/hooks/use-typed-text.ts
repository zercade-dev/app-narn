import { useEffect, useRef } from 'react';
import { handBack, type TypedText } from '../lib/typed-text.js';
import { useStringStore } from '../stores/string-store.js';
import { useAskBeforeLeaving } from './use-ask-before-leaving.js';

/**
 * Looks after what is typed in an editor and not saved yet (`null`: nothing). The browser
 * asks before it is lost with the page. When the string leaves the project meanwhile, for
 * example because somebody has imported a new file, its editor closes and the person gets
 * the text back.
 */
export function useTypedText(typed: TypedText | null): void {
  const hasTyped = typed !== null;
  useAskBeforeLeaving(hasTyped);
  const latest = useRef(typed);
  useEffect(() => {
    latest.current = typed;
  });
  useEffect(() => {
    if (!hasTyped) return;
    return useStringStore.subscribe((now, before) => {
      const mine = latest.current;
      if (!mine || now.entries === before.entries) return;
      const has = ({ loadedProjectId, entries }: typeof now) =>
        loadedProjectId === mine.projectId && entries.some(({ id }) => id === mine.entryId);
      // With another project, all of its strings go, but none has left it.
      if (now.loadedProjectId === mine.projectId && has(before) && !has(now)) handBack(mine);
    });
  }, [hasTyped]);
}
