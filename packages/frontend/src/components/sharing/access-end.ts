/** When an access ends: after one of a few periods, or with a day the owner picks. */
export type EndChoice = 'hours24' | 'days7' | 'days30' | 'months3' | 'day';

export interface AccessEnd {
  choice: EndChoice;
  /** The last day as `YYYY-MM-DD`, for the choice `day`. */
  day: string;
}

export const END_CHOICES: readonly EndChoice[] = ['hours24', 'days7', 'days30', 'months3', 'day'];
export const DEFAULT_END: AccessEnd = { choice: 'days30', day: '' };

const HOUR_MS = 3_600_000;
/** The first and the last of these are also the least and the most the server accepts. */
const HOURS = { hours24: 24, days7: 7 * 24, days30: 30 * 24, months3: 92 * 24 };

/** The day of a moment where the owner is. */
function dayOf(date: Date): string {
  const parts = [date.getFullYear(), date.getMonth() + 1, date.getDate()];
  return parts.map((part) => String(part).padStart(2, '0')).join('-');
}

function midnightAfter(day: string): Date {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  return new Date(year, month - 1, date + 1);
}

/** The days somebody can pick right now. */
export function selectableDays(): { first: string; last: string } {
  const now = Date.now();
  const latest = new Date(now + HOURS.months3 * HOUR_MS);
  latest.setDate(latest.getDate() - 1);
  return { first: dayOf(new Date(now + HOURS.hours24 * HOUR_MS)), last: dayOf(latest) };
}

/** `undefined` for a day that can't be picked, which also happens when somebody types it. */
export function hoursFromNow({ choice, day }: AccessEnd): number | undefined {
  if (choice !== 'day') return HOURS[choice];
  const hours = (midnightAfter(day).getTime() - Date.now()) / HOUR_MS;
  return hours >= HOURS.hours24 && hours <= HOURS.months3 ? hours : undefined;
}
