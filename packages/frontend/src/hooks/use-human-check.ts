import { useEffect, useState } from 'react';
import { createHumanCheck, type CheckState, type Proofs } from '../lib/human-check.js';
import { useUiSettings } from '../stores/ui-settings-store.js';

export interface HumanCheckOfForm extends Proofs {
  state: CheckState;
  /** For the element that the check is shown in. */
  setBox: (box: HTMLElement | null) => void;
  startOver: () => void;
}

/** The check that somebody is a person, for one form. It only runs while `isOnScreen`. */
export function useHumanCheck(isOnScreen = true): HumanCheckOfForm {
  const [state, setState] = useState<CheckState>('working');
  const [{ show, proof, usedUp, startOver, giveUp }] = useState(() => createHumanCheck(setState));
  const [box, setBox] = useState<HTMLElement | null>(null);
  const isDark = useUiSettings((s) => s.darkMode);
  const language = useUiSettings((s) => s.language);

  useEffect(() => {
    if (!box || !isOnScreen) return;
    return show(box, { language, isDark });
  }, [box, isOnScreen, language, isDark, show]);
  useEffect(() => giveUp, [giveUp]);

  return { state, setBox, proof, usedUp, startOver };
}
