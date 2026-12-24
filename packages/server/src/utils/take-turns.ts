import { setImmediate as letOthersRun } from 'node:timers/promises';

/** How long work may go on in one piece while others wait. */
const TURN_MS = 25;

/**
 * For loops that can get long: await the returned function in every round, and
 * other requests get their turn whenever the loop has kept them waiting.
 */
export function takeTurns(): () => Promise<void> {
  let started = performance.now();
  return async () => {
    if (performance.now() - started < TURN_MS) return;
    await letOthersRun();
    started = performance.now();
  };
}
