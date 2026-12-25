import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { ConflictDecision, WebConflict } from '@zercade-dev/narn-shared';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { languageName } from '../../lib/log-presentation/registry.js';
import { formatDateAndTime } from '../../lib/project-display.js';
import { listConflicts, settleConflicts } from '../../lib/web-connection.js';
import { useStringStore } from '../../stores/string-store.js';
import { useWebConnection } from '../../stores/web-connection-store.js';
import { useWebRequest } from './use-web-request.js';

type Keep = ConflictDecision['keep'];

/** More than that at once is slow to draw. The next ones follow when these are settled. */
const SHOWN = 100;

interface SideProps {
  readonly title: string;
  readonly text?: WebConflict['mine'];
  readonly language: string;
  readonly testId: string;
  readonly children: ReactNode;
}

/** One of the two texts, with the button that keeps it. */
function Side({ title, text, language, testId, children }: SideProps) {
  const { t } = useTranslation('connect');
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-md border p-2">
      <p className="text-xs text-muted-foreground">
        {title}
        {text?.status === 'reviewed' && ` · ${t('conflicts.approved')}`}
      </p>
      {text?.text ? (
        <p
          lang={language}
          dir="auto"
          className="break-words whitespace-pre-wrap"
          data-testid={testId}
        >
          {text.text}
        </p>
      ) : (
        <p className="text-muted-foreground italic" data-testid={testId}>
          {t('conflicts.noText')}
        </p>
      )}
      {children}
    </div>
  );
}

interface ConflictRowProps {
  readonly conflict: WebConflict;
  readonly isBusy: boolean;
  readonly onKeep: (keep: Keep) => void;
}

function ConflictRow({ conflict, isBusy, onKeep }: ConflictRowProps) {
  const { t } = useTranslation('connect');
  const { entryId, language, source, mine, theirs, reason, author } = conflict;
  const isGone = reason === 'gone';
  const date = author && formatDateAndTime(author.at);
  const who = author?.you ? 'byYou' : author?.by ? 'by' : 'bySomebody';
  return (
    <li
      className="space-y-2 rounded-md border bg-muted/30 p-3"
      data-testid={`conflict-${entryId}-${language}`}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 break-words whitespace-pre-wrap text-muted-foreground">{source}</p>
        <span className="shrink-0 text-xs font-medium">{languageName(language)}</span>
      </div>
      {reason !== 'changed' && <p className="text-xs">{t(`conflicts.reason.${reason}`)}</p>}
      <div className="grid gap-2 sm:grid-cols-2">
        <Side
          title={t('conflicts.theirs')}
          text={theirs}
          language={language}
          testId="conflict-theirs"
        >
          {author && (
            <p className="text-xs text-muted-foreground" data-testid="conflict-author">
              {t(`conflicts.${who}`, { name: author.by, date })}
            </p>
          )}
          {!isGone && (
            <Button
              variant="outline"
              size="sm"
              className="mt-auto self-start"
              disabled={isBusy}
              onClick={() => onKeep('theirs')}
              data-testid="conflict-keep-theirs"
            >
              {t('conflicts.keep')}
            </Button>
          )}
        </Side>
        <Side title={t('conflicts.mine')} text={mine} language={language} testId="conflict-mine">
          <Button
            variant="outline"
            size="sm"
            className="mt-auto self-start"
            disabled={isBusy}
            onClick={() => onKeep(isGone ? 'theirs' : 'mine')}
            data-testid={isGone ? 'conflict-discard' : 'conflict-keep-mine'}
          >
            {t(isGone ? 'conflicts.discard' : 'conflicts.use')}
          </Button>
        </Side>
      </div>
    </li>
  );
}

/** Asks once more before every conflict is settled the same way. */
function AllAtOnce({
  count,
  isBusy,
  onKeep,
}: {
  readonly count: number;
  readonly isBusy: boolean;
  readonly onKeep: (keep: Keep) => void;
}) {
  const { t } = useTranslation('connect');
  const [asked, setAsked] = useState<Keep | null>(null);
  if (asked) {
    return (
      <div className="flex flex-wrap items-center gap-2" role="alert">
        <p>{t(`conflicts.sure.${asked}`, { count })}</p>
        <Button
          variant="destructive"
          size="sm"
          disabled={isBusy}
          onClick={() => {
            setAsked(null);
            onKeep(asked);
          }}
          data-testid="conflicts-all-confirm"
        >
          {t('conflicts.yes')}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setAsked(null)}>
          {t('common:cancel')}
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap gap-2">
      {(['theirs', 'mine'] as const).map((keep) => (
        <Button
          key={keep}
          variant="ghost"
          size="sm"
          disabled={isBusy}
          onClick={() => setAsked(keep)}
          data-testid={`conflicts-all-${keep}`}
        >
          {t(`conflicts.all.${keep}`)}
        </Button>
      ))}
    </div>
  );
}

interface ConflictsDialogProps {
  readonly projectId: string;
  readonly onClose: () => void;
}

/** The texts of a copy that somebody changed in the web version meanwhile, too. */
export function ConflictsDialog({ projectId, onClose }: ConflictsDialogProps) {
  const { t } = useTranslation('connect');
  const [conflicts, setConflicts] = useState<WebConflict[] | null>(null);
  const [isOutdated, setIsOutdated] = useState(false);
  const { send, isBusy, problem } = useWebRequest();
  const loadState = useWebConnection((s) => s.load);
  const refreshRows = useStringStore((s) => s.refreshChangedEntries);
  const list = useRef<HTMLUListElement>(null);
  const done = useRef<HTMLButtonElement>(null);
  /** Where the decision was made that the list doesn't show yet. */
  const decidedAt = useRef<number | null>(null);

  useEffect(() => {
    void send(async () => setConflicts(await listConflicts(projectId)));
    // Once. What changes while the dialog is open turns up with the next decision.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  useEffect(() => {
    if (isBusy || decidedAt.current === null) return;
    // The button is gone when it has done its work, so the focus goes on to the next one.
    const rows = list.current?.children ?? [];
    const next = rows[Math.min(decidedAt.current, rows.length - 1)]?.querySelector('button');
    (next ?? done.current)?.focus();
    decidedAt.current = null;
  }, [conflicts, isBusy]);

  const settle = async (settled: readonly WebConflict[], keep: Keep, at = 0): Promise<void> => {
    decidedAt.current = at;
    const decisions = settled.map(({ entryId, language, theirs, reason }) => ({
      entryId,
      language,
      // There is nowhere to send a text whose string is gone.
      keep: reason === 'gone' ? ('theirs' as const) : keep,
      theirs: theirs?.text ?? null,
    }));
    await send(async () => {
      const count = await settleConflicts(projectId, { decisions });
      setIsOutdated(count < decisions.length);
      setConflicts(await listConflicts(projectId));
    });
    void loadState();
    void refreshRows(projectId);
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-3xl" data-testid="conflicts-dialog">
        <DialogHeader className="pr-8">
          <DialogTitle>{t('conflicts.title')}</DialogTitle>
          <DialogDescription>{t('conflicts.description')}</DialogDescription>
        </DialogHeader>
        {isOutdated && (
          <p role="status" className="font-medium" data-testid="conflicts-outdated">
            {t('conflicts.outdated')}
          </p>
        )}
        {problem && (
          <p role="alert" className="text-destructive">
            {problem}
          </p>
        )}
        <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 pb-1">
          {!conflicts && !problem && <p className="text-muted-foreground">{t('common:loading')}</p>}
          {conflicts?.length === 0 && <p data-testid="conflicts-none">{t('conflicts.none')}</p>}
          {conflicts && conflicts.length > 0 && (
            <ul ref={list} className="space-y-2">
              {conflicts.slice(0, SHOWN).map((conflict, i) => (
                <ConflictRow
                  key={`${conflict.entryId}:${conflict.language}`}
                  conflict={conflict}
                  isBusy={isBusy}
                  onKeep={(keep) => void settle([conflict], keep, i)}
                />
              ))}
            </ul>
          )}
          {conflicts && conflicts.length > SHOWN && (
            <p className="pt-2 text-muted-foreground">
              {t('conflicts.more', { count: conflicts.length - SHOWN })}
            </p>
          )}
        </div>
        <DialogFooter className="items-center justify-between">
          {conflicts && conflicts.length > 1 ? (
            <AllAtOnce
              count={conflicts.length}
              isBusy={isBusy}
              onKeep={(keep) => void settle(conflicts, keep)}
            />
          ) : (
            <span />
          )}
          <Button ref={done} onClick={onClose} data-testid="conflicts-done">
            {t('conflicts.done')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
