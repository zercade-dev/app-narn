/**
 * Provider slowdowns on a run. A run engine wraps its provider work in
 * `tracker.run(...)`; every overload, rate limit, timeout or network failure the
 * guarded fetch sees inside it lands here and is folded into
 * `status.providerSlowdown`, which persists with the run and reaches the client
 * through the normal run polling. Observation only: nothing here changes how a
 * call is retried or routed.
 */
import {
  RunStatusCode,
  runWithStrainSink,
  type ProviderSlowdownSource,
  type RunStatus,
  type StrainEvent,
  type StrainSink,
} from '@zercade-dev/narn-shared';

/** How long the provider must stay quiet before a slowdown stops being active. */
export const SLOWDOWN_QUIET_MS = 30_000;
/** Strain events can arrive in bursts; status writes are spaced at least this far apart. */
export const SLOWDOWN_EMIT_THROTTLE_MS = 3_000;
/** How often the active slowdown is checked for clearing. */
export const SLOWDOWN_TICK_MS = 5_000;

export interface RunSlowdownTrackerOptions {
  /** Persists the run status; called only while the run is running. */
  emit: () => void;
  /** The run's cancel signal: once aborted, nothing is recorded. */
  signal?: AbortSignal;
  onDispose?: () => void;
  now?: () => number;
}

function isTerminal(status: RunStatusCode): boolean {
  return (
    status === RunStatusCode.Completed ||
    status === RunStatusCode.Failed ||
    status === RunStatusCode.Cancelled
  );
}

export class RunSlowdownTracker implements StrainSink {
  readonly signal?: AbortSignal;
  private readonly status: RunStatus;
  private readonly emitStatus: () => void;
  private readonly onDispose?: () => void;
  private readonly now: () => number;
  private inFlight = 0;
  private lastStrainAt = 0;
  private successSinceStrain = false;
  private lastEmitAt: number | undefined;
  private tick: ReturnType<typeof setInterval> | undefined;
  private trailingEmit: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;

  constructor(status: RunStatus, opts: RunSlowdownTrackerOptions) {
    this.status = status;
    this.emitStatus = opts.emit;
    this.signal = opts.signal;
    this.onDispose = opts.onDispose;
    this.now = opts.now ?? Date.now;
  }

  /** Runs `fn` with this tracker as the strain sink, counting it as a call in flight. */
  async run<T>(fn: () => Promise<T>): Promise<T> {
    // The tick is what notices the run has ended, so a run that never strains needs it too.
    this.startTick();
    this.inFlight++;
    try {
      return await runWithStrainSink(this, fn);
    } finally {
      this.inFlight--;
    }
  }

  onStrain(e: StrainEvent): void {
    if (this.ignoring()) return;
    // Freeway rate limits are its normal way of spreading work over free quotas.
    if (e.reason === 'rate-limited' && e.tag?.freeway) return;
    const source: ProviderSlowdownSource = { reason: e.reason };
    if (e.tag?.moduleId !== undefined) source.moduleId = e.tag.moduleId;
    if (e.tag?.model !== undefined) source.model = e.tag.model;

    const now = this.now();
    const prev = this.status.providerSlowdown;
    const byReason = { ...prev?.byReason };
    byReason[e.reason] = (byReason[e.reason] ?? 0) + 1;
    this.status.providerSlowdown = {
      active: { ...source, since: prev?.active?.since ?? now },
      retries: (prev?.retries ?? 0) + 1,
      byReason,
      last: { ...source },
    };
    this.lastStrainAt = now;
    this.successSinceStrain = false;
    this.startTick();
    this.requestEmit();
  }

  onSuccess(): void {
    if (this.ignoring()) return;
    this.successSinceStrain = true;
  }

  /** Stops the timers and drops the active marker; safe to call more than once. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.tick) clearInterval(this.tick);
    if (this.trailingEmit) clearTimeout(this.trailingEmit);
    this.tick = undefined;
    this.trailingEmit = undefined;
    if (this.status.providerSlowdown) delete this.status.providerSlowdown.active;
    try {
      this.onDispose?.();
    } catch {
      // Observing must never break the run.
    }
  }

  private ignoring(): boolean {
    return this.disposed || this.signal?.aborted === true;
  }

  private startTick(): void {
    if (this.tick || this.disposed) return;
    this.tick = setInterval(() => this.onTick(), SLOWDOWN_TICK_MS);
    this.tick.unref?.();
  }

  private onTick(): void {
    if (isTerminal(this.status.status)) {
      this.dispose();
      return;
    }
    const slowdown = this.status.providerSlowdown;
    if (!slowdown?.active) return;
    const quiet = this.now() - this.lastStrainAt >= SLOWDOWN_QUIET_MS;
    if (quiet && (this.successSinceStrain || this.inFlight === 0)) {
      delete slowdown.active;
      this.requestEmit();
    }
  }

  /** Emits now, or once the throttle window since the last emit has passed. */
  private requestEmit(): void {
    if (this.trailingEmit) return;
    const now = this.now();
    const wait =
      this.lastEmitAt === undefined ? 0 : this.lastEmitAt + SLOWDOWN_EMIT_THROTTLE_MS - now;
    if (wait <= 0) {
      this.emitNow();
      return;
    }
    this.trailingEmit = setTimeout(() => {
      this.trailingEmit = undefined;
      this.emitNow();
    }, wait);
    this.trailingEmit.unref?.();
  }

  private emitNow(): void {
    if (this.disposed || this.status.status !== RunStatusCode.Running) return;
    this.lastEmitAt = this.now();
    try {
      this.emitStatus();
    } catch {
      // Observing must never break the run.
    }
  }
}
