import type { TFunction } from 'i18next';
import type { WebCopyState } from '@zercade-dev/narn-shared';

/** How the sync of a copy is going, in a sentence or two. */
export function copyStatus({ problem, unsent }: WebCopyState, t: TFunction<'connect'>): string {
  const waiting = unsent > 0 && t('webCopy.unsent', { count: unsent });
  if (!problem) return waiting || t('webCopy.inSync');
  return [t(`problem.${problem}`), waiting].filter(Boolean).join(' ');
}
