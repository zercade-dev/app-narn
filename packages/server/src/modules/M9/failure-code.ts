import {
  isParseFailureMessage,
  type ControlledFailureReason,
  type FailureCode,
} from '@zercade-dev/narn-shared';
import {
  isModelUnavailableError,
  isRateLimitError,
  isRunCancellingAuthError,
  isTimeoutFailure,
  isTransientProviderError,
  isTransientProviderFailure,
} from './errors.js';

const CONTROLLED_REASONS: readonly FailureCode[] = [
  'no-route',
  'module-disabled',
  'module-not-found',
];
const EMPTY_REPLY_MESSAGES = ['empty translation', 'empty result'];

function messageOf(err: unknown): string {
  if (typeof err === 'string') return err;
  if (
    err &&
    typeof err === 'object' &&
    typeof (err as { message?: unknown }).message === 'string'
  ) {
    return (err as { message: string }).message;
  }
  return '';
}

function statusOf(err: unknown): number | undefined {
  if (err && typeof err === 'object') {
    const s = (err as { statusCode?: unknown }).statusCode;
    if (typeof s === 'number') return s;
  }
  return undefined;
}

/**
 * The FailureCode for a controlled (pre-dispatch) failure reason. The reasons
 * are themselves codes, except the Freeway ones: `freeway-no-buckets` (no
 * provider could serve the pair) is fixed the same way as a missing route,
 * `freeway-off-in-project` (only a provider that the project switched off could)
 * by switching it on, and `freeway-bad-credentials` (only a provider whose key
 * was rejected could) by correcting that key, like any other auth failure.
 */
export function controlledFailureCode(reason: ControlledFailureReason): FailureCode {
  if (reason === 'freeway-no-buckets') return 'no-route';
  if (reason === 'freeway-off-in-project') return 'module-disabled';
  if (reason === 'freeway-bad-credentials') return 'auth';
  return reason;
}

/** Map a final failure onto the closed FailureCode list. Order encodes precedence. */
export function classifyFailure(err: unknown): FailureCode {
  const message = messageOf(err);
  const controlled = CONTROLLED_REASONS.find((c) => c === message);
  if (controlled) return controlled;
  // A refused text can have the words of a refused key, so words alone don't count.
  if (isRunCancellingAuthError(err)) return 'auth';
  if (isRateLimitError(err)) return 'rate-limit';
  if (isModelUnavailableError(err)) return 'model-unavailable';
  if (isTimeoutFailure(err)) return 'timeout';
  if (isParseFailureMessage(message)) return 'parse-failure';
  if (EMPTY_REPLY_MESSAGES.includes(message)) return 'empty-reply';
  const status = statusOf(err);
  if (
    isTransientProviderError(err) ||
    isTransientProviderFailure(err) ||
    (status !== undefined && status >= 500)
  ) {
    return 'provider-error';
  }
  return 'unknown';
}
