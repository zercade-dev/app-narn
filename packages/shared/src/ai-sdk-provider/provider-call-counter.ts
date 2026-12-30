/**
 * Per-dispatch provider-call counter.
 *
 * The quota ledger debits once per engine dispatch on the assumption that one
 * dispatch is one provider request. That assumption is false: `splitAndRetry`
 * halves a failing batch and issues a fresh call per half, recursively, all
 * inside a single dispatch — so a ledger built on it reads LOW against what the
 * provider actually counted, and keeps dispatching against quota that is
 * already spent.
 *
 * Counting lives at the guarded-fetch seam rather than in any one feature,
 * because that seam is the single place every provider HTTP call passes: batch
 * splits, transient retries, redirect hops, and whatever multi-call path is
 * added next are all counted without knowing they exist.
 *
 * AsyncLocalStorage rather than a module-level counter: dispatches run
 * concurrently on the bounded queue, and each needs its own tally.
 */
import { AsyncLocalStorage } from 'node:async_hooks';

const storage = new AsyncLocalStorage<{
  calls: number;
  maxCalls?: number;
  onLimit?: () => void;
  mayCall?: (callsSoFar: number) => Promise<boolean>;
  providerMs?: number;
}>();

/**
 * Runs `fn` with a fresh tally and reports how many provider calls it made.
 * Callers outside a scope are unaffected — {@link countProviderCall} is a no-op
 * with no store, so nothing has to know it is being counted.
 */
export async function runCountingProviderCalls<T>(
  fn: () => Promise<T>,
  /**
   * Called once the scope settles, successfully or not. A dispatch that made
   * provider calls and then threw still spent them, and the ledger has to see
   * that — the normal return value cannot carry a count out of a rejection.
   */
  onSettled?: (calls: number, providerMs: number | undefined) => void,
  options?: {
    /** Stop counted requests before they exceed this dispatch's remaining allowance. */
    maxCalls?: number;
    onLimit?: () => void;
    /**
     * Asked right before each request, after every wait for a slot or a retry. A
     * request it turns down fails without being sent or counted.
     */
    mayCall?: (callsSoFar: number) => Promise<boolean>;
  },
): Promise<{ result: T; calls: number }> {
  const ctx = { calls: 0, providerMs: undefined as number | undefined, ...options };
  try {
    const result = await storage.run(ctx, fn);
    return { result, calls: ctx.calls };
  } finally {
    // `ctx.calls` is already final by the time this runs, on both the
    // success and rejection paths — `finally` always runs after `fn`
    // settles, whichever way, and before the outer promise itself settles.
    onSettled?.(ctx.calls, ctx.providerMs);
  }
}

/** Measure only time spent in a provider call, excluding limiter and retry waits. */
export async function measureProviderCall<T>(fn: () => Promise<T>): Promise<T> {
  const ctx = storage.getStore();
  if (!ctx) return fn();
  const started = performance.now();
  try {
    return await fn();
  } finally {
    ctx.providerMs = (ctx.providerMs ?? 0) + (performance.now() - started);
  }
}

/** What a request fails with that the scope didn't let out. The provider never saw it. */
export const REQUEST_WITHHELD_MESSAGE = 'provider request withheld';

/** Count and time a provider SDK call that does not use the guarded fetch. */
export function runMeasuredProviderCall<T>(fn: () => Promise<T>): Promise<T> {
  const asked = askBeforeProviderCall();
  if (asked) return asked.then(() => countAndMeasure(fn));
  return countAndMeasure(fn);
}

function countAndMeasure<T>(fn: () => Promise<T>): Promise<T> {
  countProviderCall();
  return measureProviderCall(fn);
}

/**
 * Asks the enclosing scope whether the next request may go out, and rejects if
 * not. Undefined when nobody wants to be asked, so that a call without such a
 * scope stays as synchronous as it was.
 */
export function askBeforeProviderCall(): Promise<void> | undefined {
  const ctx = storage.getStore();
  if (!ctx?.mayCall) return undefined;
  return ctx.mayCall(ctx.calls).then((allowed) => {
    if (!allowed) throw new Error(REQUEST_WITHHELD_MESSAGE);
  });
}

/** Records one outbound provider request against the enclosing scope, if any. */
export function countProviderCall(): void {
  const ctx = storage.getStore();
  if (!ctx) return;
  if (ctx.maxCalls !== undefined && ctx.calls >= ctx.maxCalls) {
    ctx.onLimit?.();
    throw new Error('provider request limit reached');
  }
  ctx.calls += 1;
}
