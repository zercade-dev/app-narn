/**
 * Error-classification helpers for the M9 TranslationEngine retry logic.
 */
import { AUTH_401_MESSAGE_RE, RATE_LIMIT_MESSAGE_RE } from '@zercade-dev/narn-shared';

/**
 * Whether an error message signals an auth/authorization failure. Reuses the
 * canonical shared 401 vocabulary (the single source of truth, kept aligned
 * with the AI SDK provider layer) and composes the 403/forbidden/permission-
 * denied additions on top, since a few modules surface auth failures only as a
 * downgraded `error` string rather than a structured AuthError.
 */
const AUTH_MESSAGE_RE = new RegExp(
  `${AUTH_401_MESSAGE_RE.source}|\\b403\\b|forbidden|permission[\\s_-]*denied`,
  'i',
);

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * A {@link sleep} that resolves early when `signal` aborts, so a cancelled
 * run doesn't stay parked in the backoff. Resolves (never rejects) on abort —
 * the {@link withRateLimitRetry} loop re-checks cancellation right after and
 * throws {@link CancelledError} itself, so there's no unhandled rejection to
 * chase. The timer and the abort listener are always torn down (whichever
 * fires first clears the other), so neither leaks. With no `signal`, or an
 * already finite short delay, it behaves exactly like {@link sleep}.
 */
export function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout>;
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Upper bound on an honored provider `Retry-After`. A hostile or broken BYOK
 * endpoint returning `Retry-After: 3600` would otherwise park a slot in the
 * process-global, cross-tenant queue for an hour; the delay is clamped to
 * this so a single tenant can't monopolize a slot on a provider's say-so.
 */
export const MAX_RETRY_AFTER_MS = 60_000;

/**
 * A provider-supplied `retryAfterMs`, clamped to {@link MAX_RETRY_AFTER_MS} so a
 * hostile or broken endpoint cannot sideline a free-tier bucket beyond a minute
 * on its own say-so. Absent ⇒ the caller's own fallback (for a Freeway cooldown,
 * the bucket's next day-scale reset).
 */
export function retryAfterMsOf(err: unknown): number | undefined {
  if (typeof err !== 'object' || err === null || !('retryAfterMs' in err)) return undefined;
  const value = (err as { retryAfterMs?: unknown }).retryAfterMs;
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return undefined;
  return Math.min(Math.round(value), MAX_RETRY_AFTER_MS);
}

/**
 * Floor for a rate limit the provider named as per-MINUTE but sent without a
 * `Retry-After`. Just over a minute, so the window has certainly rolled over.
 */
export const PER_MINUTE_RATE_LIMIT_COOLDOWN_MS = 70_000;

/** Shortest cooldown a provider's own per-minute retry hint may produce. */
export const MIN_HINTED_COOLDOWN_MS = 5_000;

/** "try again in 2.5s" / "retry in 1m30.5s" / "try again in 350ms" in a 429 message. */
const MESSAGE_RETRY_HINT_RE =
  /(?:try\s+again|retry)\s+in\s+(?:(\d+(?:\.\d+)?)\s*m(?!s))?\s*(?:(\d+(?:\.\d+)?)\s*(ms|s)\b)?/i;

/** The retry delay a 429's prose states, in ms (clamped like a Retry-After), or undefined. */
export function messageRetryHintMs(message: string): number | undefined {
  const match = MESSAGE_RETRY_HINT_RE.exec(message);
  if (!match) return undefined;
  const minutes = match[1] === undefined ? 0 : Number(match[1]);
  const rest = match[2] === undefined ? 0 : Number(match[2]) * (match[3] === 'ms' ? 1 : 1000);
  const total = Math.round(minutes * 60_000 + rest);
  if (!Number.isFinite(total) || total <= 0) return undefined;
  return Math.min(total, MAX_RETRY_AFTER_MS);
}

/**
 * Cooldown for a per-minute limit: the provider's own retry hint (header, else
 * the message's "try again in Xs") with a {@link MIN_HINTED_COOLDOWN_MS} floor;
 * the {@link PER_MINUTE_RATE_LIMIT_COOLDOWN_MS} window floor when it gave none.
 */
function perMinuteCooldownMs(retryAfter: number | undefined, message: string): number {
  const hint = retryAfter ?? messageRetryHintMs(message);
  if (hint === undefined) return PER_MINUTE_RATE_LIMIT_COOLDOWN_MS;
  return Math.max(hint, MIN_HINTED_COOLDOWN_MS);
}

/**
 * A rate limit the provider named as per-MINUTE ("...-per-min",
 * "requests per minute").
 */
const PER_MINUTE_LIMIT_RE = /\bper[-_\s]?min(ute)?s?\b/i;

/**
 * A camelCase PerMinute quota id (Google style:
 * `GenerateRequestsPerMinutePerProjectPerModel`). Google's minute-scale 429
 * carries the same "exceeded your current quota" prose as the daily one, with
 * the scale visible only in the violated quota's id — the id names THIS
 * limit's window, so it is authoritative and must be tested before the
 * day-scale guard. Case-sensitive so lower-case prose that merely contains
 * the letters ("supermini") never matches.
 */
const CAMEL_MINUTE_QUOTA_RE = /PerMinute/;

/** A camelCase PerDay quota id (Google style) — the id names this limit's window. */
const CAMEL_DAY_QUOTA_RE = /PerDay/;

/** Day-scale prose ("per day", "daily") — explicit, authoritative. */
const DAY_PROSE_RE = /\bper[-_\s]?day\b|\bdaily\b/i;

/**
 * Generic quota boilerplate that appears on Google 429s of EVERY scale
 * ("exceeded your current quota", "check your plan and billing"). Alone it
 * still day-parks (a genuinely daily 429 carries a misleading short
 * "retry in Ns"), but a stated `limit: N` matching the bucket's rpm
 * reclassifies it as minute-scale first.
 */
const GENERIC_QUOTA_RE = /exceeded\s+your[\s\w]*\s+quota|check your plan and billing/i;

/** The violated limit's stated value ("limit: 5"), when the provider names it. */
const STATED_LIMIT_RE = /\blimit:?\s*(\d+)\b/i;

/**
 * How long a rate-limited Freeway bucket cools. A limit the provider named as
 * per-minute cools for the provider's own retry hint (`Retry-After`, else the
 * message's "try again in Xs"; 5s floor) and for the 70s window floor when it
 * gave none. A limit whose message names a
 * day-scale quota is dead for the day regardless of any Retry-After it
 * carries. Otherwise, when the caller passes the bucket's declared `rpm`/
 * `rpd` and the 429's prose states a `limit: N` naming neither window
 * explicitly, a stated limit equal to `rpm` (and not also equal to `rpd`)
 * reclassifies generic quota boilerplate as minute-scale; a stated limit
 * equal to `rpd` confirms the day-scale park. Any other rate limit uses the
 * provider's own `Retry-After`, or undefined — which falls back to the
 * bucket's next day-scale reset.
 */
export function rateLimitCooldownMs(
  err: unknown,
  limits?: { rpm?: number; rpd?: number },
): number | undefined {
  const retryAfter = retryAfterMsOf(err);
  const message = err instanceof Error ? err.message : String(err);
  if (PER_MINUTE_LIMIT_RE.test(message) || CAMEL_MINUTE_QUOTA_RE.test(message)) {
    return perMinuteCooldownMs(retryAfter, message);
  }
  if (DAY_PROSE_RE.test(message) || CAMEL_DAY_QUOTA_RE.test(message)) return undefined;
  const stated = STATED_LIMIT_RE.exec(message);
  if (stated && limits !== undefined && limits.rpm !== limits.rpd) {
    const n = Number(stated[1]);
    if (n === limits.rpm) return perMinuteCooldownMs(retryAfter, message);
    if (n === limits.rpd) return undefined;
  }
  if (GENERIC_QUOTA_RE.test(message)) return undefined;
  return retryAfter;
}

/**
 * A provider reporting the MODEL itself is gone — retired, renamed, or never
 * accessible to this key — as opposed to a transient fault. Distinct from a
 * rate limit or auth failure: the bucket can never serve again this window,
 * so its cooldown should run to the day reset, not the 15-minute
 * provider-error window.
 */
const MODEL_UNAVAILABLE_RE =
  /model[\s\S]{0,80}?(does not exist|not found|no longer (available|supported))|no such model|decommissioned|has been retired|deprecated[\s\S]{0,40}removed/i;

/**
 * Whether an error (or a module's per-result `error` string) signals that
 * the MODEL is unavailable, not just rate-limited or unauthenticated: "The
 * model `x` does not exist or you do not have access to it", "model not
 * found", "no such model", "has been decommissioned/deprecated/retired", or
 * a structured 404. Word-anchored on "model" for the does-not-exist/
 * not-found forms so a generic 404 page ("page not found") doesn't match.
 */
export function isModelUnavailableError(err: unknown): boolean {
  if (err && typeof err === 'object') {
    const e = err as { statusCode?: unknown; message?: unknown };
    const msg = typeof e.message === 'string' ? e.message : '';
    if (e.statusCode === 404) return true;
    if (MODEL_UNAVAILABLE_RE.test(msg)) return true;
    return false;
  }
  return MODEL_UNAVAILABLE_RE.test(String(err));
}

/**
 * Vocabulary for a passing provider fault — a 5xx, a timeout, or the
 * provider's own "high demand"/"try again later" phrasing — worth one retry,
 * as opposed to a rate limit, an auth failure, or a model that is gone for
 * good. Deliberately disjoint from {@link RATE_LIMIT_MESSAGE_RE},
 * {@link AUTH_MESSAGE_RE}/{@link AUTH_STATUS_TOKEN_RE}, and
 * {@link MODEL_UNAVAILABLE_RE} (see {@link isTransientProviderError}'s
 * precedence contract and the negative tests pinning it).
 */
const TRANSIENT_PROVIDER_RE =
  /high[\s-]?demand|try again later|temporarily unavailable|\boverloaded\b|service unavailable|\b503\b|internal error|\b500\b|\btimed?[\s-]?out\b|\btimeout\b/i;

/**
 * Whether an error (or a module's per-result `error` string) signals a
 * TRANSIENT provider fault — a passing 5xx, a timeout, or the provider's own
 * "high demand"/"try again later" messaging — worth one retry, as opposed to
 * a rate limit, an auth failure, or a model the provider will never serve
 * again this window.
 *
 * PRECEDENCE CONTRACT: this classifier's vocabulary is disjoint from
 * {@link isRateLimitError}, {@link isRunCancellingAuthError}/{@link isAuthError},
 * and {@link isModelUnavailableError} by construction — but an error can
 * still carry BOTH a structured signal one of those owns (a 401 statusCode,
 * a typed RateLimitError) AND transient-sounding prose in its message.
 * Callers MUST check the other three classifiers FIRST and only fall
 * through to this one when none of them matched; this function does not
 * re-derive that ordering itself.
 */
export function isTransientProviderError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return TRANSIENT_PROVIDER_RE.test(msg);
}

/** HTTP statuses that report a passing fault, not a bad request or a missing endpoint. */
const TRANSIENT_STATUS_CODES: ReadonlySet<number> = new Set([500, 502, 503, 504, 529]);
/**
 * Wording for a passing provider fault. Module results flatten errors to strings,
 * so this is usually all there is to go on. Separate from
 * {@link TRANSIENT_PROVIDER_RE}, which also decides partial-batch parking, and
 * stricter: a status number needs context, so "exceeds the maximum (500)" isn't
 * a 500, and "try again later" must end the thought, so advice to retry with
 * different content isn't a passing fault.
 */
const PASSING_FAULT_RE =
  /high[\s-]?demand|try again later(?!\s+\w)|temporarily unavailable|\boverloaded\b|service unavailable|service is currently unavailable|internal error|bad gateway|gateway time|internal server error|server had an error|provider returned error|connection error|\bterminated\b|cannot connect to api|other side closed|upstream connect error|fetch failed|network error|socket hang up|econn\w+|enotfound/i;
/** A 5xx named as a status. Only this form yields to {@link CLIENT_ERROR_RE}. */
const PASSING_FAULT_STATUS_RE =
  /\b(?:status|code|http|error|upstream)[\s:=]*5\d\d\b|\b5\d\d\b[\s:-]*(?:service|server|internal|gateway)/i;
/**
 * A request that ran out of time. It keeps the generic cooldown: each attempt
 * can hold a batch for minutes, so a strike tends to land outside the flap
 * window and a short cooldown would never escalate. A gateway's own 504 reply
 * came back at once, so it isn't one of these.
 */
const TIMEOUT_RE = /(?<!gateway[\s-])\btimed?[\s-]?out\b|etimedout/i;
/** Longest stated delay honoured, as the text comes straight from the provider. */
const MAX_STATED_RETRY_MS = 24 * 60 * 60_000;
/** A stated retry delay in an error's text, such as Google's "Please retry in 43.5s". */
const RETRY_IN_TEXT_RE = /\bretry in (\d+(?:\.\d+)?)\s*s(?:ec(?:ond)?s?)?\b/i;
/** A client-error marker, so a 400 quoting "at most 500 items" isn't read as a 500. */
const CLIENT_ERROR_RE = /\b4\d\d\b|bad request/i;

/**
 * Whether a Freeway provider failure is a passing fault worth retrying the same
 * model soon, rather than one that will keep failing until something changes (a
 * 400, a retired model, anything unrecognised) or a timeout. Same precedence contract as
 * {@link isTransientProviderError}: rate limits and auth failures are classified
 * first. A structured status decides alone; a batch's downgraded per-result
 * error string has only its text to go on.
 */
export function isTransientProviderFailure(err: unknown): boolean {
  if (isModelUnavailableError(err)) return false;
  const status =
    err && typeof err === 'object' ? (err as { statusCode?: unknown }).statusCode : undefined;
  if (typeof status === 'number') return TRANSIENT_STATUS_CODES.has(status);
  const msg = err instanceof Error ? err.message : String(err);
  if (TIMEOUT_RE.test(msg)) return false;
  if (PASSING_FAULT_RE.test(msg)) return true;
  return PASSING_FAULT_STATUS_RE.test(msg) && !CLIENT_ERROR_RE.test(msg);
}

/** Whether a failure is a request running out of time; see {@link TIMEOUT_RE}. */
export function isTimeoutFailure(err: unknown): boolean {
  return TIMEOUT_RE.test(err instanceof Error ? err.message : String(err));
}

/** How long a provider asked us to wait: the longer of its Retry-After and any delay in its text. */
export function providerRetryHintMs(err: unknown): number | undefined {
  const stated = RETRY_IN_TEXT_RE.exec(err instanceof Error ? err.message : String(err));
  const statedMs = stated ? Math.ceil(Number(stated[1]) * 1000) : undefined;
  const fromText =
    statedMs !== undefined && Number.isFinite(statedMs)
      ? Math.min(statedMs, MAX_STATED_RETRY_MS)
      : undefined;
  const fromHeader = retryAfterMsOf(err);
  if (fromText === undefined) return fromHeader;
  return Math.max(fromText, fromHeader ?? 0);
}

/**
 * Whether an error (or a module's per-result `error` string) signals a 429.
 * Detects the shared typed RateLimitError by name first, then falls back to
 * the canonical shared message vocabulary (which covers Google's quota
 * phrasing — "You exceeded your current quota" carries neither "429" nor
 * "rate limit"), so the engine's cool-down retry actually engages for those.
 */
export function isRateLimitError(err: unknown): boolean {
  if (err && typeof err === 'object' && (err as { name?: unknown }).name === 'RateLimitError') {
    return true;
  }
  const msg = err instanceof Error ? err.message : String(err);
  return RATE_LIMIT_MESSAGE_RE.test(msg);
}

/**
 * Whether an error (or a module's per-result `error` string) signals an
 * authentication/authorization failure — HTTP 401 (invalid credential) or 403
 * (forbidden). Detects the shared `AuthError` (by `name`/`statusCode`) and falls
 * back to the broad message text, since several modules surface auth failures
 * only as a downgraded `error` string.
 *
 * This is the LENIENT, message-level classifier — suitable for per-entry
 * labelling/diagnostics. It deliberately does NOT drive run cancellation: the
 * free-text `forbidden`/`permission denied` vocabulary also matches benign
 * model/content refusals ("content forbidden by safety policy"), which must fail
 * a single entry, not the whole run. Use {@link isRunCancellingAuthError} for
 * the whole-run cancel decision.
 */
export function isAuthError(err: unknown): boolean {
  if (err && typeof err === 'object') {
    const e = err as { name?: unknown; statusCode?: unknown };
    if (e.name === 'AuthError') return true;
    if (e.statusCode === 401 || e.statusCode === 403) return true;
  }
  const msg = err instanceof Error ? err.message : String(err);
  return AUTH_MESSAGE_RE.test(msg);
}

/** Explicit HTTP 401/403 status token — the only auth marker trustworthy on a
 * bare downgraded error STRING. The shared `AuthError` normalizes the status
 * code INTO its message (see `AuthError` ctor), so a genuine auth failure
 * surfaced only as a `.error` string still carries `401`/`403`; a model/content
 * refusal ("content forbidden by safety policy") does not. */
const AUTH_STATUS_TOKEN_RE = /\b401\b|\b403\b/;

/**
 * STRICT auth classifier that gates whole-run cancellation. Cancelling a
 * run on an auth failure is correct only when the credential is genuinely bad
 * for every job — so we require a STRUCTURED signal (a typed `AuthError`, or an
 * explicit numeric `statusCode` of 401/403 carried on the thrown error), and
 * for the batch path's downgraded per-result `error` STRINGS we accept only an
 * explicit `401`/`403` status token, NOT the broad `forbidden`/`permission
 * denied` vocabulary that {@link isAuthError} matches. This keeps a per-entry
 * content refusal from tearing down an entire run while still cancelling on a
 * real invalid/forbidden credential (whose message is 401/403-normalized).
 */
export function isRunCancellingAuthError(err: unknown): boolean {
  if (err && typeof err === 'object') {
    const e = err as { name?: unknown; statusCode?: unknown };
    if (e.name === 'AuthError') return true;
    if (e.statusCode === 401 || e.statusCode === 403) return true;
  }
  const msg = err instanceof Error ? err.message : String(err);
  return AUTH_STATUS_TOKEN_RE.test(msg);
}

/**
 * Whether the provider refused the key itself, which Freeway then notes. A locked
 * vault, a missing key or a refused text isn't that.
 */
export function isKeyRejection(err: unknown): boolean {
  return !isRateLimitError(err) && isRunCancellingAuthError(err);
}

/**
 * Delay (ms) before the next rate-limit retry. Honors a provider-supplied
 * `retryAfterMs` when the error carries one (shared RateLimitError — DeepL
 * and the AI SDK layer attach it); otherwise exponential backoff from
 * `baseMs` (default 1s) with ±20% jitter so concurrent jobs don't retry in
 * lockstep.
 */
export function retryDelayMs(err: unknown, attempt: number, baseMs = 1000): number {
  if (typeof err === 'object' && err !== null && 'retryAfterMs' in err) {
    const retryAfterMs = (err as { retryAfterMs?: unknown }).retryAfterMs;
    if (typeof retryAfterMs === 'number' && Number.isFinite(retryAfterMs) && retryAfterMs > 0) {
      return Math.min(Math.round(retryAfterMs), MAX_RETRY_AFTER_MS);
    }
  }
  const base = baseMs * 2 ** attempt;
  const jitter = 1 + (Math.random() * 0.4 - 0.2);
  return Math.round(base * jitter);
}

export interface RateLimitRetryOptions {
  /** Max attempts including the first (default 3). */
  attempts?: number;
  /** Base delay (ms) for exponential backoff; forwarded to {@link retryDelayMs}. */
  baseDelayMs?: number;
  /**
   * Throw a {@link CancelledError} before each attempt when this returns true,
   * so an aborted/cancelled run stops retrying immediately. The thrown error is
   * recognised by {@link isAbortError}, so callers treat it as an abort.
   */
  isCancelled?: () => boolean;
  /**
   * Called once per scheduled rate-limit retry, before the backoff sleep, with
   * the just-failed attempt index (0-based), the chosen delay, and the error.
   * Lets callers record metrics / per-entry retry counts without duplicating
   * the loop.
   */
  onRetry?: (attempt: number, delayMs: number, err: unknown) => void;
  /**
   * When provided, the between-attempt backoff sleep races against this signal
   * so a cancel/abort interrupts the wait promptly instead of parking the queue
   * slot for the full delay. After an interrupted sleep the loop's cancellation
   * check throws {@link CancelledError}, so an aborted retry stops.
   */
  signal?: AbortSignal;
}

/**
 * Runs `fn` with rate-limit-aware retries for the M9 dispatch pipeline
 * (the batch loop in `processBatchJob`). Retries only on
 * `isRateLimitError`; any other error (or the final attempt) rethrows. Honors
 * the provider's `retryAfterMs` via {@link retryDelayMs}.
 */
export async function withRateLimitRetry<T>(
  fn: () => Promise<T>,
  options: RateLimitRetryOptions = {},
): Promise<T> {
  const { attempts = 3, baseDelayMs, isCancelled, onRetry, signal } = options;
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (isCancelled?.() || signal?.aborted) throw new CancelledError();
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (!isRateLimitError(err) || attempt === attempts - 1) throw err;
      const delay = retryDelayMs(err, attempt, baseDelayMs);
      onRetry?.(attempt, delay, err);
      await abortableSleep(delay, signal);
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

/**
 * Thrown by {@link withRateLimitRetry} when a run is cancelled mid-retry. Named
 * `'AbortError'` so {@link isAbortError} recognises it by `name`, while the
 * message stays descriptive (a generic `new Error('cancelled')` lost that
 * distinction in logs).
 */
export class CancelledError extends Error {
  constructor(message = 'cancelled') {
    super(message);
    this.name = 'AbortError';
  }
}

interface AbortErrorLike extends Error {
  code?: string;
}

export function isAbortError(err: unknown): boolean {
  if (err instanceof Error) {
    return (
      err.name === 'AbortError' ||
      err.message === 'cancelled' ||
      err.message === 'The user aborted a request.' ||
      (err as AbortErrorLike).code === 'ABORT_ERR'
    );
  }
  return err === 'cancelled';
}

/** The per-minute usage a provider 429 reports ("Limit 8000, Used 7969, Requested 573"). */
export interface RateLimitUsage {
  kind: 'tokens' | 'requests';
  limit: number;
  used: number;
  requested?: number;
}

const USAGE_FIGURES_RE = /\blimit:?\s*(\d+)\s*,\s*used:?\s*(\d+)(?:\s*,\s*requested:?\s*(\d+))?/i;
const TOKENS_MINUTE_RE = /tokens\s+per\s+minute|\bTPM\b/i;
const REQUESTS_MINUTE_RE = /requests\s+per\s+minute|\bRPM\b/i;

/**
 * The usage figures a per-minute 429 states, with which allowance they speak
 * for. Undefined unless the message names a per-minute token or request limit
 * AND carries the Limit/Used pair.
 */
export function rateLimitUsageOf(err: unknown): RateLimitUsage | undefined {
  const message = err instanceof Error ? err.message : String(err);
  const figures = USAGE_FIGURES_RE.exec(message);
  if (!figures) return undefined;
  const kind = TOKENS_MINUTE_RE.test(message)
    ? 'tokens'
    : REQUESTS_MINUTE_RE.test(message)
      ? 'requests'
      : undefined;
  if (kind === undefined) return undefined;
  return {
    kind,
    limit: Number(figures[1]),
    used: Number(figures[2]),
    ...(figures[3] !== undefined ? { requested: Number(figures[3]) } : {}),
  };
}

/** The retry delay a 429 carries: its Retry-After, else the message's "try again in Xs". */
export function rateLimitRetryHintMs(err: unknown): number | undefined {
  return (
    retryAfterMsOf(err) ?? messageRetryHintMs(err instanceof Error ? err.message : String(err))
  );
}
