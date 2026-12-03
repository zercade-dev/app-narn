import type { NumberChange } from '@zercade-dev/narn-shared';
import { OrphanTextDiff } from './OrphanTextDiff.js';

export interface OrphanSourceDiffProps {
  /** The orphan's source text. */
  oldText: string;
  /** The source text of the entry it became; without one, the orphan's text is shown alone. */
  newText?: string;
  /** The numbers that changed, by their place among the source text's numbers. */
  numberChanges?: NumberChange[];
  className?: string;
}

/** The orphan's source text against the source text of the entry it became. */
export function OrphanSourceDiff(props: Readonly<OrphanSourceDiffProps>) {
  return <OrphanTextDiff {...props} data-testid="orphan-source-diff" />;
}
