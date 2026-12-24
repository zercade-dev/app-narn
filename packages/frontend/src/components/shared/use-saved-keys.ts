import { useCallback, useEffect, useState } from 'react';
import { checkPassedEnds } from '../../lib/share-api.js';
import { listSavedKeys, openedLinks, type SavedKey } from '../../lib/share-storage.js';

/**
 * The projects this browser has a key for: at once, and again when the server knows
 * more about the ones whose end date has passed. Nothing happens without `isWanted`.
 */
export function useSavedKeys(isWanted = true) {
  const [keys, setKeys] = useState<SavedKey[]>([]);
  const list = useCallback(async () => setKeys(await listSavedKeys()), []);

  useEffect(() => {
    if (!isWanted) return;
    void (async () => {
      await list();
      if (await checkPassedEnds()) await list();
    })();
    openedLinks.addEventListener('saved', list);
    return () => openedLinks.removeEventListener('saved', list);
  }, [isWanted, list]);

  return { keys, list };
}
