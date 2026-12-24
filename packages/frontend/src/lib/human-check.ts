/**
 * Proofs that somebody is a person, from the check in `check-module.ts`. Loading it
 * is tried again for a while, because on some networks the first try often gets
 * stuck. Whoever needs a proof waits as long as it takes, since a person may tick
 * the box at any time.
 */
import { loadCheckModule, type CheckWidget } from './check-module.js';

export type CheckState =
  /** It loads, or decides without the person. */
  | 'working'
  /** Loading didn't work and is tried again. */
  | 'slow'
  /** Nothing has come for a while. Starting over may help. */
  | 'stuck'
  /** The person has to do something. */
  | 'their-turn'
  /** There is a proof. */
  | 'done'
  /** This server has no check. */
  | 'not-needed';

const RETRY_AFTER_MS = [2000, 5000, 10_000, 20_000];
const STUCK_AFTER_MS = 15_000;

interface Waiting {
  resolve: (proof: string | undefined) => void;
  reject: (reason: Error) => void;
}

/** Where requests get the proof that they come from a person. */
export interface Proofs {
  /** Resolves once there is one, or with `undefined` when the server wants none. */
  proof: () => Promise<string | undefined>;
  /** The server may have looked at this one, which it does only once. Gets the next one ready. */
  usedUp: (proof: string | undefined) => void;
}

export interface HumanCheck extends Proofs {
  /** Puts the check into `box`. Returns how to take it out. Whoever waits goes on waiting. */
  show: (box: HTMLElement, look: { language: string; isDark: boolean }) => () => void;
  startOver: () => void;
  /** Nobody needs a proof any more. */
  giveUp: () => void;
}

export function createHumanCheck(onState: (state: CheckState) => void): HumanCheck {
  let state: CheckState = 'working';
  const waiting: Waiting[] = [];
  let held: string | undefined;
  let widget: CheckWidget | null = null;
  let start = (): void => {};
  let timer: ReturnType<typeof setTimeout> | undefined;

  const goTo = (next: CheckState): void => {
    clearTimeout(timer);
    state = next;
    onState(next);
  };
  const expectProof = (): void => {
    goTo('working');
    timer = setTimeout(() => goTo('stuck'), STUCK_AFTER_MS);
  };

  const onProof = (proof: string): void => {
    held = proof;
    goTo('done');
    for (const { resolve } of waiting.splice(0)) resolve(proof);
  };

  return {
    show(box, look) {
      let run = 0;
      const clear = (): number => {
        run += 1;
        clearTimeout(timer);
        widget?.remove();
        widget = null;
        held = undefined;
        return run;
      };
      start = () => {
        const mine = clear();
        const isLate = (): boolean => mine !== run;
        const unlessLate =
          <T extends unknown[]>(then: (...args: T) => void) =>
          (...args: T): void => {
            if (!isLate()) then(...args);
          };
        const load = async (): Promise<void> => {
          const { start: startWidget } = await loadCheckModule();
          if (isLate()) return;
          if (!startWidget) {
            goTo('not-needed');
            for (const { resolve } of waiting.splice(0)) resolve(undefined);
            return;
          }
          const shown = await startWidget(box, {
            ...look,
            onProof: unlessLate(onProof),
            onLost: unlessLate(() => {
              held = undefined;
              if (state === 'done') expectProof();
            }),
            onTurn: unlessLate((isTheirs) => {
              if (isTheirs) goTo('their-turn');
              // The proof can come first.
              else if (state === 'their-turn') expectProof();
            }),
          });
          if (isLate()) {
            shown.remove();
            return;
          }
          widget = shown;
          expectProof();
        };
        const tryToLoad = async (): Promise<void> => {
          for (const pause of RETRY_AFTER_MS) {
            try {
              return await load();
            } catch {
              if (isLate()) return;
              // Without `goTo`, because the time until it is stuck goes on.
              if (state === 'working') onState((state = 'slow'));
              await new Promise((resolve) => setTimeout(resolve, pause));
              if (isLate()) return;
            }
          }
          await load().catch(() => {});
        };
        expectProof();
        void tryToLoad();
      };
      start();
      return () => {
        clear();
        start = () => {};
      };
    },
    proof() {
      if (state === 'not-needed') return Promise.resolve(undefined);
      if (held !== undefined) return Promise.resolve(held);
      return new Promise((resolve, reject) => {
        waiting.push({ resolve, reject });
        // Maybe it has given up while there was no connection.
        if (state === 'stuck') start();
      });
    },
    usedUp(proof) {
      // Another one may be there or on its way already.
      if (proof === undefined || proof !== held) return;
      held = undefined;
      expectProof();
      widget?.again();
    },
    startOver: () => start(),
    giveUp() {
      for (const { reject } of waiting.splice(0)) reject(new Error('Nobody waits for the check'));
    },
  };
}
