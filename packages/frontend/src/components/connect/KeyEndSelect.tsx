import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import i18n from '../../i18n/index.js';
import type { KeyEnd } from './key-ends.js';

const duration = ({ count, unit }: KeyEnd): string =>
  new Intl.NumberFormat([i18n.resolvedLanguage ?? 'en', 'en'], {
    style: 'unit',
    unit,
    unitDisplay: 'long',
  }).format(count);

interface KeyEndSelectProps {
  readonly ends: readonly KeyEnd[];
  readonly hours: number;
  readonly onChange: (hours: number) => void;
}

/** How long a key works, counted from now. */
export function KeyEndSelect({ ends, hours, onChange }: KeyEndSelectProps) {
  const { t } = useTranslation('connect');
  const id = useId();
  const items = ends.map((end) => ({ value: end.hours, label: duration(end) }));
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{t('worksFor')}</Label>
      <Select
        items={items}
        value={hours}
        onValueChange={(value) => value !== null && onChange(value)}
      >
        <SelectTrigger id={id} className="w-40" data-testid="api-key-end">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map(({ value, label }) => (
            <SelectItem key={value} value={value}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
