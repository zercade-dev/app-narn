import { Fragment, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { findNumberTokens, type NumberChange } from '@zercade-dev/narn-shared';
import { cn } from '@/lib/utils';
import { diffWords, type DiffSegment } from '@/lib/word-diff';

export interface OrphanSourceDiffProps {
  /** The orphan's source text. */
  oldText: string;
  /** The source text of the entry it became; without one, the orphan's text is shown alone. */
  newText?: string;
  /** The numbers that changed, by their place among the source text's numbers. */
  numberChanges?: NumberChange[];
  className?: string;
}

function push(out: DiffSegment[], type: DiffSegment['type'], text: string): void {
  if (text === '') return;
  const last = out.at(-1);
  if (last?.type === type) last.text += text;
  else out.push({ type, text });
}

function pushAll(out: DiffSegment[], segments: DiffSegment[]): void {
  for (const segment of segments) push(out, segment.type, segment.text);
}

/**
 * The diff of a numbers-only change: each changed number struck out and
 * replaced where it stands, and the text between the numbers diffed word by
 * word, so a unit written against a number ("12s") is not marked as changed.
 * Undefined when the changes do not line up with the numbers of the two texts.
 */
function numberDiff(
  oldText: string,
  newText: string,
  changes: NumberChange[],
): DiffSegment[] | undefined {
  const oldNumbers = findNumberTokens(oldText);
  const newNumbers = findNumberTokens(newText);
  if (oldNumbers.length !== newNumbers.length) return undefined;
  const changed = new Set<number>();
  for (const change of changes) {
    if (
      oldNumbers[change.index]?.value !== change.from ||
      newNumbers[change.index]?.value !== change.to
    ) {
      return undefined;
    }
    changed.add(change.index);
  }

  const out: DiffSegment[] = [];
  let oldAt = 0;
  let newAt = 0;
  for (const [index, before] of oldNumbers.entries()) {
    const after = newNumbers[index];
    // A number that differs without being listed as a change: the two disagree.
    if (!changed.has(index) && before.value !== after.value) return undefined;
    pushAll(out, diffWords(oldText.slice(oldAt, before.start), newText.slice(newAt, after.start)));
    if (changed.has(index)) {
      push(out, 'removed', before.value);
      push(out, 'added', after.value);
    } else {
      push(out, 'equal', after.value);
    }
    oldAt = before.end;
    newAt = after.end;
  }
  pushAll(out, diffWords(oldText.slice(oldAt), newText.slice(newAt)));
  return out;
}

function diffSegments(
  oldText: string,
  newText: string | undefined,
  numberChanges: NumberChange[] | undefined,
): DiffSegment[] {
  if (newText === undefined) return oldText === '' ? [] : [{ type: 'equal', text: oldText }];
  if (numberChanges !== undefined && numberChanges.length > 0) {
    const numbers = numberDiff(oldText, newText, numberChanges);
    if (numbers !== undefined) return numbers;
  }
  return diffWords(oldText, newText);
}

/**
 * The orphan's source text against the source text of the entry it became,
 * as one inline diff: removed text struck out, added text highlighted, and a
 * changed number replaced exactly where it stands.
 */
export function OrphanSourceDiff({
  oldText,
  newText,
  numberChanges,
  className,
}: Readonly<OrphanSourceDiffProps>) {
  const { t } = useTranslation('orphans');
  const segments = useMemo(
    () => diffSegments(oldText, newText, numberChanges),
    [oldText, newText, numberChanges],
  );
  return (
    <p
      className={cn('whitespace-pre-wrap break-words text-sm leading-relaxed', className)}
      data-testid="orphan-source-diff"
    >
      {segments.map((segment, i) => {
        // Segments are positional and fully re-derived whenever either text changes.
        const key = `${segment.type}-${i}`;
        if (segment.type === 'removed') {
          // Struck-out and highlighted text sit side by side, so a screen reader
          // hears which is which instead of the two run together.
          return (
            <Fragment key={key}>
              <span className="sr-only">{t('detail.diff.was')} </span>
              <del className="rounded-sm bg-status-fail/15 px-0.5 text-status-fail line-through">
                {segment.text}
              </del>
            </Fragment>
          );
        }
        if (segment.type === 'added') {
          return (
            <Fragment key={key}>
              <span className="sr-only"> {t('detail.diff.now')} </span>
              <ins className="rounded-sm bg-status-pass/20 px-0.5 text-status-pass no-underline">
                {segment.text}
              </ins>
            </Fragment>
          );
        }
        return <span key={key}>{segment.text}</span>;
      })}
    </p>
  );
}
