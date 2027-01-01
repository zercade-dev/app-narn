/**
 * How shared projects and the people in them are shown (cloud only). A single
 * `displayName` centralizes the `@alias/name` rule so the selector list rows and
 * the selector trigger in `Sidebar.tsx` can't drift from each other;
 * `rowTintClass` centralizes the own-vs-collab fixed-hue row tint the same way.
 * `personLabel` and `formatEnd` do that for names and for when an access ends.
 */
import i18n from '../i18n/index.js';

export interface DisplayNameArgs {
  name: string;
  role: 'owner' | 'collaborator';
  /** The collaboration's OWNER alias (`ownerNicknames[id]`), `null` when the owner hasn't claimed one. */
  ownerNickname: string | null;
  /** The current viewer's own claimed alias, `null` when unclaimed. */
  selfNickname: string | null;
  /** Gate: local/open-core mode always renders the bare name, no `@…/` prefix. */
  cloudManaged: boolean;
}

/**
 * `@alias/name` display rule (cloud mode only; bare `name` otherwise):
 * - Own project (`role: 'owner'`): `@<selfNickname>/name`, falling back to
 *   `@me/name` when the viewer hasn't claimed a nickname.
 * - Collaboration (`role: 'collaborator'`): ALWAYS the owner's alias
 *   (`@<ownerNickname>/name`), independent of the viewer's own alias.
 *   Falls back to `@…/name` when the owner hasn't claimed one yet (mirrors
 *   the prior inline Sidebar behavior).
 */
export function displayName(args: DisplayNameArgs): string {
  if (!args.cloudManaged) return args.name;
  const alias =
    args.role === 'collaborator' ? (args.ownerNickname ?? '…') : (args.selfNickname ?? 'me');
  return `@${alias}/${args.name}`;
}

/**
 * Full-row own-vs-collaboration tint (blue vs amber; fixed hues, not the theme
 * accent). Opacity-tint background + colored left edge so it reads on ANY
 * surface — light/dark popovers and the techno theme's dark-in-light sidebar —
 * while text color stays inherited from the surface.
 */
export function rowTintClass(role: 'owner' | 'collaborator'): string {
  return role === 'collaborator'
    ? 'border-l-2 border-l-amber-500 bg-amber-500/10 hover:bg-amber-500/20'
    : 'border-l-2 border-l-blue-500 bg-blue-500/10 hover:bg-blue-500/20';
}

/** People have a nickname, except those with an access key: the owner gave them a name. */
export function personLabel(userId: string, name: string): string {
  return userId.startsWith('guest_') ? name : `@${name}`;
}

/** Follows the language chosen in NARN, while `toLocaleString()` follows the browser. */
function inChosenLanguage(date: string | number, options: Intl.DateTimeFormatOptions): string {
  const moment = new Date(date);
  // `format` throws on a broken date, and one in old data must not take the page down.
  if (Number.isNaN(moment.getTime())) return '';
  return new Intl.DateTimeFormat([i18n.resolvedLanguage ?? 'en', 'en'], options).format(moment);
}

/** An exact moment, like the one when a key ends. */
export function formatDateAndTime(date: string | number): string {
  return inChosenLanguage(date, { dateStyle: 'medium', timeStyle: 'short' });
}

/** With seconds, for what can happen several times in a minute, like runs and backups. */
export function formatToTheSecond(date: string | number): string {
  return inChosenLanguage(date, { dateStyle: 'medium', timeStyle: 'medium' });
}

export function formatDate(date: string | number): string {
  return inChosenLanguage(date, { dateStyle: 'medium' });
}

export function formatTime(date: string | number): string {
  return inChosenLanguage(date, { timeStyle: 'medium' });
}

/** Follows the language chosen in NARN, while `toLocaleString()` follows the browser. */
export function formatNumber(value: number): string {
  return new Intl.NumberFormat([i18n.resolvedLanguage ?? 'en', 'en']).format(value);
}

/**
 * When the access of somebody ends. Shown a minute early, so an end at midnight
 * reads as the day it was chosen for and not as the next one.
 */
export function formatEnd(date: string): string {
  return formatDateAndTime(Date.parse(date) - 60_000);
}
