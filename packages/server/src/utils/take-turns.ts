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

/** Runs a generator to its end, and lets others have their turn between its steps. */
export async function runInTurns<T>(steps: Iterator<unknown, T>): Promise<T> {
  const nextTurn = takeTurns();
  let step = steps.next();
  while (!step.done) {
    await nextTurn();
    step = steps.next();
  }
  return step.value;
}
