import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import type { HumanCheckOfForm } from '../../hooks/use-human-check.js';
import type { CheckState } from '../../lib/human-check.js';

const TEXTS: Partial<Record<CheckState, string>> = {
  slow: 'securityCheck.slow',
  stuck: 'securityCheck.stuck',
};
const TEXTS_WHILE_WAITING: typeof TEXTS = {
  ...TEXTS,
  working: 'securityCheck.working',
  'their-turn': 'securityCheck.theirTurn',
};

interface HumanCheckProps {
  readonly check: HumanCheckOfForm;
  /** Whether the form has been sent and waits for the check. */
  readonly isWaiting: boolean;
}

/** The check that somebody is a person, and what to do when it doesn't go on by itself. */
export function HumanCheck({ check, isWaiting }: HumanCheckProps) {
  const { t } = useTranslation('shared');
  const { state, setBox, startOver } = check;
  const text = (isWaiting ? TEXTS_WHILE_WAITING : TEXTS)[state];
  const all = useRef<HTMLDivElement>(null);
  const isPersonsTurn = isWaiting && (state === 'their-turn' || state === 'stuck');
  // Whoever sends the form with the Enter key may not have got as far as this.
  useEffect(() => {
    if (isPersonsTurn) all.current!.scrollIntoView({ block: 'nearest' });
  }, [isPersonsTurn]);
  return (
    <div
      ref={all}
      className="space-y-1.5"
      hidden={state === 'not-needed'}
      data-testid="human-check"
    >
      {/* As high as the check, so that nothing jumps when it arrives. */}
      <div ref={setBox} className="min-h-[70px]" />
      <p role="status" className="text-muted-foreground">
        {text && t(text)}
      </p>
      {state === 'stuck' && (
        <Button type="button" variant="outline" size="sm" onClick={startOver}>
          {t('tryAgain')}
        </Button>
      )}
    </div>
  );
}
