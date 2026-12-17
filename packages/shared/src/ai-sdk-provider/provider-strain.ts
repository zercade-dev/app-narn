/**
 * Provider strain scope.
 *
 * Every provider HTTP call passes the guarded fetch, so that seam reports each
 * response or rejection here. A run engine installs a sink around its work and
 * learns when the provider is overloaded, rate limiting or timing out, without
 * the call sites knowing they are observed.
 *
 * Kept separate from the call counter: the two scopes nest independently.
 * AsyncLocalStorage because dispatches run concurrently and each needs its own
 * sink and call tag.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { SlowdownReason } from '../types/runs.js';

export interface ProviderCallTag {
  moduleId: string;
  model?: string;
  freeway?: boolean;
}

export interface StrainEvent {
  reason: SlowdownReason;
  tag?: ProviderCallTag;
}

export interface StrainSink {
  onStrain(e: StrainEvent): void;
  onSuccess(): void;
  /** When aborted, the sink hears nothing further. */
  readonly signal?: AbortSignal;
}

const storage = new AsyncLocalStorage<{ sink?: StrainSink; tag?: ProviderCallTag }>();

const NETWORK_RE = /econnreset|econnrefused|eai_again|enotfound|fetch failed|socket hang up/i;
const TIMEOUT_RE = /etimedout|timed?\s*out/i;

/** Maps an HTTP status to a strain reason; undefined for statuses that are not strain. */
export function classifyStrainStatus(status: number): SlowdownReason | undefined {
  if (status === 429) return 'rate-limited';
  if (status === 503 || status === 529) return 'overloaded';
  if (status === 500 || status === 502 || status === 504) return 'provider-error';
  return undefined;
}

/** Maps a thrown fetch error to a strain reason; a plain abort is not strain. */
export function classifyStrainRejection(err: unknown): SlowdownReason | undefined {
  if (err === null || typeof err !== 'object') return undefined;
  const name = (err as { name?: unknown }).name;
  if (name === 'TimeoutError') return 'timeout';
  if (name === 'AbortError') return undefined;
  const message = String((err as { message?: unknown }).message ?? '');
  if (TIMEOUT_RE.test(message)) return 'timeout';
  if (NETWORK_RE.test(message)) return 'network';
  return undefined;
}

export function runWithStrainSink<T>(sink: StrainSink, fn: () => Promise<T>): Promise<T> {
  return storage.run({ sink, tag: storage.getStore()?.tag }, fn);
}

export function withProviderCallTag<T>(tag: ProviderCallTag, fn: () => Promise<T>): Promise<T> {
  return storage.run({ sink: storage.getStore()?.sink, tag }, fn);
}

/** Reports a response to the enclosing sink: 2xx is a success, strain statuses are strain. */
export function reportProviderResponse(status: number): void {
  const ctx = storage.getStore();
  const sink = ctx?.sink;
  if (!sink || sink.signal?.aborted) return;
  try {
    const reason = classifyStrainStatus(status);
    if (reason) sink.onStrain({ reason, tag: ctx.tag });
    else if (status >= 200 && status < 300) sink.onSuccess();
  } catch {
    // Observing must never break a provider call.
  }
}

export function reportProviderRejection(err: unknown): void {
  const ctx = storage.getStore();
  const sink = ctx?.sink;
  if (!sink || sink.signal?.aborted) return;
  try {
    const reason = classifyStrainRejection(err);
    if (reason) sink.onStrain({ reason, tag: ctx.tag });
  } catch {
    // Observing must never break a provider call.
  }
}
