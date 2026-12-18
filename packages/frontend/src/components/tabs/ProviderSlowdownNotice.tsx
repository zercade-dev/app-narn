import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { AlertCircle } from 'lucide-react';
import {
  RunStatusCode,
  type ProviderSlowdownSource,
  type RunStatus,
  type SlowdownReason,
} from '@zercade-dev/narn-shared';
import { providerName } from '@/lib/simple-provider';

/** The provider (and model, when known) a slowdown names, in plain words. */
export function slowdownProviderLabel(src: ProviderSlowdownSource, t: TFunction): string {
  if (!src.moduleId) return t('runs.slowdown.unknownProvider');
  const name = providerName(src.moduleId);
  return src.model ? `${name} (${src.model})` : name;
}

/** Whether a run's card has any notice line to show below its row. */
export function hasRunNotices(run: RunStatus): boolean {
  return Boolean(run.providerFailureNotices?.length) || (run.providerSlowdown?.retries ?? 0) > 0;
}

/** The reason with the most retries; ties go to the most recent one. */
function dominantReason(slowdown: NonNullable<RunStatus['providerSlowdown']>): SlowdownReason {
  let best = slowdown.last.reason;
  let bestCount = slowdown.byReason[best] ?? 0;
  for (const [reason, count] of Object.entries(slowdown.byReason) as [SlowdownReason, number][]) {
    if (count > bestCount) {
      best = reason;
      bestCount = count;
    }
  }
  return best;
}

/** A live line while the provider strains, a quiet summary line once the run has ended. */
export function ProviderSlowdownNotice({ run }: Readonly<{ run: RunStatus }>) {
  const { t } = useTranslation('strings');
  const slowdown = run.providerSlowdown;
  if (!slowdown) return null;
  const inFlight = run.status === RunStatusCode.Pending || run.status === RunStatusCode.Running;

  if (inFlight) {
    if (!slowdown.active) return null;
    return (
      <div
        className="mt-1 flex items-start gap-1 text-[10px] text-status-warn"
        data-testid={`run-slowdown-live-${run.runId}`}
      >
        <AlertCircle className="size-3 shrink-0" />
        <span className="min-w-0 [overflow-wrap:anywhere]">
          {t(`runs.slowdown.live.${slowdown.active.reason}`, {
            provider: slowdownProviderLabel(slowdown.active, t),
            count: slowdown.retries,
          })}
        </span>
      </div>
    );
  }

  if (slowdown.retries <= 0) return null;
  const reason = dominantReason(slowdown);
  return (
    <div
      className="mt-1 flex items-start gap-1 text-[10px] text-muted-foreground"
      data-testid={`run-slowdown-summary-${run.runId}`}
    >
      <AlertCircle className="size-3 shrink-0" />
      <span className="min-w-0 [overflow-wrap:anywhere]">
        {t('runs.slowdown.summary', {
          provider: slowdownProviderLabel(slowdown.last, t),
          reason: t(`runs.slowdown.reason.${reason}`),
          count: slowdown.retries,
        })}
      </span>
    </div>
  );
}
