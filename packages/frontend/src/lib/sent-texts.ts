import type { TranslationRecord } from '@zercade-dev/narn-shared';

/**
 * What this page has sent for a translation, until the server has it. It is kept here and
 * not in the editors: the click that leaves an editor often leaves its page as well, and
 * the save can still fail after that.
 */
interface SentText {
  readonly record: TranslationRecord;
  /** What it replaces, in order: the stored ones the page has shown, and those sent. */
  readonly before: readonly (TranslationRecord | undefined)[];
  /** Ends with the record, or with null when it could not be saved. */
  readonly saved: Promise<TranslationRecord | null>;
  /**
   * An editor offers one that was `refused` again, until it is `over`. That one is still
   * kept: maybe only the answer got lost, and the server has it.
   */
  state: 'on its way' | 'refused' | 'over';
}

/** The last one for each translation. */
export const sentTexts = new Map<string, SentText>();

export const translationKey = (projectId: string, entryId: string, language: string): string =>
  `${projectId}:${entryId}:${language}`;

interface Sending {
  readonly record: TranslationRecord;
  /** The one the page shows now. */
  readonly stored: TranslationRecord | undefined;
  readonly save: Promise<unknown>;
  /** Then an editor offers it again when it could not be saved, unless it is empty. */
  readonly isTyped: boolean;
}

export function noteSent(key: string, { record, stored, save, isTyped }: Sending): void {
  const last = sentTexts.get(key);
  const before = last ? [...last.before, last.record] : [];
  const sent: SentText = {
    record,
    before: indexOf(before, stored) < 0 ? [...before, stored] : before,
    saved: save.then(
      () => {
        // Unless one more was sent since.
        if (sentTexts.get(key) === sent) sentTexts.delete(key);
        return record;
      },
      () => {
        sent.state = isTyped ? 'refused' : 'over';
        return null;
      },
    ),
    state: 'on its way',
  };
  sentTexts.set(key, sent);
}

/** The save that is on its way, for an approval to wait for. */
export function saveOnItsWay(key: string): SentText['saved'] | undefined {
  const last = sentTexts.get(key);
  return last?.state === 'on its way' ? last.saved : undefined;
}

/** What an editor starts with that is opened now. */
export function recordToEdit<T extends TranslationRecord | undefined>(
  key: string,
  stored: T,
): TranslationRecord | T {
  const last = sentTexts.get(key);
  if (last?.state === 'refused' && (!last.record.text || !isMissing(last, stored))) {
    last.state = 'over';
  }
  return last && last.state !== 'over' ? last.record : stored;
}

/** Whether the server can still have another text than the one that was refused. */
function isMissing({ record, before }: SentText, stored: TranslationRecord | undefined): boolean {
  const at = indexOf(before, stored);
  // Otherwise it has arrived after all, or somebody has stored another one since.
  return at >= 0 && before.slice(at).some((r) => r?.text !== record.text);
}

/** The time stamp stays when only the status changes. */
const indexOf = (records: SentText['before'], one: TranslationRecord | undefined): number =>
  records.findIndex((r) => r?.timestamp === one?.timestamp);

/** Whether the text in an editor still has to be sent. `opened` is what it started with. */
export function isUnsent(
  key: string,
  text: string,
  opened: TranslationRecord | undefined,
): boolean {
  const last = sentTexts.get(key);
  if (last && last.state !== 'over') return last.state === 'refused' || text !== last.record.text;
  if (text !== (opened?.text ?? '')) return true;
  // It can have started with one that was on its way and could not be saved. Leaving it
  // is no reason to empty the translation, though.
  return text !== '' && last?.record === opened;
}

/** The person has given up what they typed. What is on its way can still fail, so it stays. */
export function giveUpTyped(key: string): void {
  const last = sentTexts.get(key);
  if (last?.state === 'refused') last.state = 'over';
}
