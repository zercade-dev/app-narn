import {
  PROBLEM_NOTIFICATION_KINDS,
  type AgentSyncData,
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

/** The entries this page has seen, by their id, as they were then. */
export type KnownEntries = ReadonlyMap<string, NotificationRecord>;

const changedAt = (n: NotificationRecord): number => Date.parse(n.createdAt);

export const entriesIn = (list: readonly NotificationRecord[]): KnownEntries =>
  new Map(list.map((n) => [n.id, n]));

/** What an agent did in the project, and what its copy got from there. */
function directionsOf({ kind, data }: NotificationRecord): { sent: boolean; fetched: boolean } {
  if (kind !== 'agent-sync') return { sent: false, fetched: false };
  const { saved, approved, changed, fetched } = (data ?? {}) as Partial<AgentSyncData>;
  return { sent: Boolean(saved || approved || changed), fetched: Boolean(fetched) };
}

/** Whether an agent that only fetched has now sent something, too, or the other way round. */
function hasNewDirection(before: NotificationRecord, now: NotificationRecord): boolean {
  const [old, current] = [directionsOf(before), directionsOf(now)];
  return (current.sent && !old.sent) || (current.fetched && !old.fetched);
}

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
    if (n.readAt !== null) return false;
    const before = known.get(n.id);
    if (!before) return true;
    return changedAt(n) - changedAt(before) >= QUIET_MS || hasNewDirection(before, n);
  };
  return list
    .filter((n) => hasCard(n) && isNews(n) && (!panelOpen || PROBLEMS.has(n.kind ?? '')))
    .slice(0, MAX_CARDS)
    .reverse();
}
