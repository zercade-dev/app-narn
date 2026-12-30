import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { END_CHOICES, selectableDays, type AccessEnd } from './access-end.js';

interface EndFieldProps {
  readonly end: AccessEnd;
  readonly onChange: (end: AccessEnd) => void;
}

/** When an access ends, counted from now. */
export function EndField({ end, onChange }: EndFieldProps) {
  const { t } = useTranslation('collab');
  const id = useId();
  const { first, last } = selectableDays();
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1.5 font-medium">{t('accessKeys.end.question')}</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-1.5">
        {END_CHOICES.map((choice) => (
          <label key={choice} className="flex items-center gap-2">
            <input
              type="radio"
              name={id}
              checked={end.choice === choice}
              onChange={() => onChange({ ...end, choice })}
              data-testid={`access-end-${choice}`}
            />
            {t(`accessKeys.end.${choice}`)}
          </label>
        ))}
      </div>
      {end.choice === 'day' && (
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-day`}>{t('accessKeys.end.lastDay')}</Label>
          <Input
            id={`${id}-day`}
            type="date"
            min={first}
            max={last}
            value={end.day}
            onChange={(e) => onChange({ ...end, day: e.target.value })}
            aria-describedby={`${id}-hint`}
            className="w-44 dark:scheme-dark"
            data-testid="access-end-last-day"
          />
          <p id={`${id}-hint`} className="text-xs text-muted-foreground">
            {t('accessKeys.end.lastDayHint')}
          </p>
        </div>
      )}
    </fieldset>
  );
}
