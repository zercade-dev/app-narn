import {
  PROBLEM_NOTIFICATION_KINDS,
  type NotificationKind,
  type NotificationRecord,
} from '@zercade-dev/narn-shared';

/** At most this many cards at once. The others are in the bell. */
const MAX_CARDS = 3;
/** An entry that counts on gets another card if this page saw its last change this long ago. */
const QUIET_MS = 5 * 60_000;

/**
 * Kinds without a card: runs report themselves where they were started, and a new
 * API key is shown to the person who has just made it.
 */
const WITHOUT_CARD: ReadonlySet<NotificationKind> = new Set([
  'run-started',
  'run-finished',
  'run-finished-with-problems',
  'run-failed',
  'api-key-created',
]);

const PROBLEMS: ReadonlySet<string> = new Set(PROBLEM_NOTIFICATION_KINDS);

export const hasCard = ({ kind }: NotificationRecord): boolean => !kind || !WITHOUT_CARD.has(kind);

/** When each known entry came or last changed, by its id. */
export type KnownEntries = ReadonlyMap<string, number>;

const changedAt = (n: NotificationRecord): number => Date.parse(n.createdAt);

export const entriesIn = (list: readonly NotificationRecord[]): KnownEntries =>
  new Map(list.map((n) => [n.id, changedAt(n)]));

/**
 * The entries to show as cards, the newest last. `list` is newest first. While the
 * notifications panel is open, only problems get one, so that they are read out.
 */
export function newCards(
  list: readonly NotificationRecord[],
  known: KnownEntries,
  panelOpen: boolean,
): NotificationRecord[] {
  const isNews = (n: NotificationRecord): boolean => {
    const before = known.get(n.id);
    if (before === undefined) return n.readAt === null;
    const wasReadSince = n.readAt !== null && Date.parse(n.readAt) >= changedAt(n);
    return !wasReadSince && changedAt(n) - before >= QUIET_MS;
  };
  return list
    .filter((n) => hasCard(n) && isNews(n) && (!panelOpen || PROBLEMS.has(n.kind ?? '')))
    .slice(0, MAX_CARDS)
    .reverse();
}
