const DAY = 24;

/** A choice of how long a key works, counted from now. */
export interface KeyEnd {
  hours: number;
  count: number;
  unit: 'hour' | 'day' | 'year';
}

export const KEY_ENDS: KeyEnd[] = [
  { hours: DAY, count: 24, unit: 'hour' },
  { hours: 7 * DAY, count: 7, unit: 'day' },
  { hours: 30 * DAY, count: 30, unit: 'day' },
  { hours: 90 * DAY, count: 90, unit: 'day' },
  { hours: 365 * DAY, count: 1, unit: 'year' },
];

/** The choices that don't make a key end sooner than it does now. The longest is always there. */
export function endsAfter(expiresAt: string): KeyEnd[] {
  const hoursLeft = (Date.parse(expiresAt) - Date.now()) / 3_600_000;
  return KEY_ENDS.filter((end, i) => end.hours > hoursLeft || i === KEY_ENDS.length - 1);
}
