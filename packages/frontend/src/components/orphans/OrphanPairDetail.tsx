import { useId, useImperativeHandle, useMemo, useState, type ReactNode, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  LanguageProposal,
  OrphanAcceptDecision,
  OrphanChangeClass,
  OrphanReviewPair,
  ProposalReason,
  ProposalVerdict,
} from '@zercade-dev/narn-shared';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { ConfirmSheet } from '../ui/confirm-sheet';
import { LangCodeChip } from '../ui/lang-code-chip';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table';
import { Textarea } from '../ui/textarea';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';
import { languageName } from '../../lib/log-presentation/registry.js';
import { percentFormatter } from './OrphanQueue.js';
import { OrphanSourceDiff } from './OrphanSourceDiff.js';
import { OrphanTargetPicker } from './OrphanTargetPicker.js';
import { hasEmptyText, type OrphanReviewState } from './use-orphan-review.js';

export interface OrphanPairDetailProps {
  projectId: string;
  pair: OrphanReviewPair;
  state: OrphanReviewState;
  /** The Orphans tour holds this orphan: nothing here may accept, delete or re-pair it. */
  held: boolean;
  /** An AI-capable module is enabled, so an AI pass can run. */
  aiAvailable: boolean;
  /** Receives the pair's actions, so keyboard shortcuts obey the same blocks as the buttons. */
  actionsRef?: Ref<OrphanPairActions>;
}

/**
 * The pair's actions as its buttons run them. Each does nothing while its
 * button is disabled.
 */
export interface OrphanPairActions {
  accept(): void;
  retranslateAll(): void;
  skip(): void;
  /** Opens the delete confirmation. */
  requestDelete(): void;
}

const HEADING = 'mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground';

/** Verdicts whose proposed text is written as shown, so the person may edit it first. */
const EDITABLE = new Set<ProposalVerdict>(['patched', 'carried', 'needs-review']);

const VERDICT_TONE: Record<ProposalVerdict, string> = {
  patched: 'border-transparent bg-status-pass/15 text-status-pass',
  'already-updated': 'border-status-pass/40 text-status-pass',
  ai: 'border-transparent bg-status-info/15 text-status-info',
  carried: 'border-transparent bg-muted text-foreground',
  kept: 'border-border text-muted-foreground',
  'needs-review': 'border-transparent bg-status-warn/15 text-status-warn',
};

/** How one language's row reads, which for a kept row depends on the person's choice. */
interface RowView {
  verdict: ProposalVerdict;
  reason?: ProposalReason;
  /** A kept row the person switched to the orphan's translation. */
  usesOrphan: boolean;
}

/**
 * A kept row switched to the orphan's translation shows what accepting does
 * with it: after a cosmetic source change that translation still fits and is
 * carried over; after any other change it goes to the AI pass, or, with no AI
 * module enabled, is carried over flagged for review.
 */
function rowView(
  proposal: LanguageProposal,
  decision: OrphanAcceptDecision | undefined,
  changeClass: OrphanChangeClass | undefined,
  aiAvailable: boolean,
): RowView {
  const switched =
    proposal.verdict === 'kept' && decision !== undefined && decision.kind !== 'keep-target';
  if (!switched) return { verdict: proposal.verdict, reason: proposal.reason, usesOrphan: false };
  if (changeClass === 'cosmetic') return { verdict: 'carried', usesOrphan: true };
  if (!aiAvailable) return { verdict: 'needs-review', reason: 'no-ai', usesOrphan: true };
  return { verdict: 'ai', usesOrphan: true };
}

/** The text a row ends up with as far as it is known now; null when the AI pass will write it. */
function shownText(proposal: LanguageProposal, view: RowView): string | null {
  if (view.verdict === 'ai') return null;
  return view.usesOrphan ? proposal.orphanText : proposal.proposedText;
}

function Kbd({ children }: Readonly<{ children: string }>) {
  return (
    <kbd aria-hidden="true" className="ml-1 font-mono text-[10px] opacity-70">
      {children}
    </kbd>
  );
}

function VerdictTag({
  verdict,
  label,
  reason,
  testId,
}: Readonly<{ verdict: ProposalVerdict; label: string; reason?: string; testId: string }>) {
  const tag = (
    <Badge variant="outline" className={VERDICT_TONE[verdict]} data-testid={testId}>
      {label}
    </Badge>
  );
  if (reason === undefined) return tag;
  return (
    <Tooltip>
      <TooltipTrigger
        type="button"
        className="inline-flex cursor-help rounded-[var(--radius)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        {tag}
        {/* Separated from the verdict, so the two are not read as one phrase. */}
        <span className="sr-only">{`, ${reason}`}</span>
      </TooltipTrigger>
      <TooltipContent side="top" className="text-xs">
        {reason}
      </TooltipContent>
    </Tooltip>
  );
}

interface ProposalRowProps {
  proposal: LanguageProposal;
  view: RowView;
  verdictLabel: string;
  reasonLabel: string | undefined;
  /** What the person typed over the proposal, when they did. */
  edit: string | undefined;
  /** The session default decides every kept row, so a row's own switch waits for it. */
  toggleLocked: boolean;
  /** The id of the table's proposed-translation column header. */
  proposedHeaderId: string;
  onEdit(text: string): void;
  onToggle(): void;
}

function ProposalRow({
  proposal,
  view,
  verdictLabel,
  reasonLabel,
  edit,
  toggleLocked,
  proposedHeaderId,
  onEdit,
  onToggle,
}: Readonly<ProposalRowProps>) {
  const { t } = useTranslation('orphans');
  const rowHeaderId = useId();
  const toggleTextId = useId();
  const { language } = proposal;

  let proposed: ReactNode;
  if (EDITABLE.has(proposal.verdict)) {
    const value = edit ?? proposal.proposedText;
    proposed = (
      <Textarea
        value={value}
        onChange={(e) => onEdit(e.target.value)}
        rows={1}
        className="min-h-9 py-1.5 text-sm"
        aria-labelledby={`${rowHeaderId} ${proposedHeaderId}`}
        // An emptied cell holds the accept back; the server refuses an empty text.
        aria-invalid={value === '' ? true : undefined}
        data-testid={`orphan-proposal-text-${language}`}
      />
    );
  } else {
    const text = shownText(proposal, view);
    proposed =
      text === null || text === '' ? (
        <span className="text-muted-foreground">—</span>
      ) : (
        <p className="whitespace-pre-wrap break-words">{text}</p>
      );
  }

  return (
    <TableRow data-testid={`orphan-proposal-${language}`} className="hover:bg-transparent">
      <TableHead scope="row" id={rowHeaderId} className="h-auto w-16 p-2 align-top font-normal">
        <span aria-hidden="true">
          <LangCodeChip code={language} />
        </span>
        <span className="sr-only">{languageName(language)}</span>
      </TableHead>
      <TableCell className="w-[40%] whitespace-pre-wrap break-words align-top text-muted-foreground">
        {proposal.orphanText === '' ? '—' : proposal.orphanText}
      </TableCell>
      <TableCell className="whitespace-normal align-top">
        {proposed}
        {/* Only a target text of its own can give way to the orphan's, and only when the orphan has one. */}
        {proposal.verdict === 'kept' && proposal.orphanText !== '' && (
          <label className="mt-1.5 flex items-center gap-2 text-xs text-muted-foreground">
            <Checkbox
              checked={view.usesOrphan}
              onCheckedChange={() => onToggle()}
              disabled={toggleLocked}
              aria-labelledby={`${rowHeaderId} ${toggleTextId}`}
              data-testid={`orphan-use-orphan-${language}`}
            />
            <span id={toggleTextId}>{t('detail.useOrphanTranslation')}</span>
          </label>
        )}
      </TableCell>
      <TableCell className="w-px whitespace-nowrap text-right align-top">
        <VerdictTag
          verdict={view.verdict}
          label={verdictLabel}
          reason={reasonLabel}
          testId={`orphan-verdict-${language}`}
        />
      </TableCell>
    </TableRow>
  );
}

/**
 * The active pair of the orphan review: how the source text changed, the
 * entry the orphan became with a control to pick another, one row per
 * language with the orphan's translation, the proposed one and its verdict,
 * and the pair's actions. Accept, re-translate and delete go through the
 * review state; delete asks first.
 */
export function OrphanPairDetail({
  projectId,
  pair,
  state,
  held,
  aiAvailable,
  actionsRef,
}: Readonly<OrphanPairDetailProps>) {
  const { t, i18n } = useTranslation('orphans');
  const percent = useMemo(() => percentFormatter(i18n.language), [i18n.language]);
  const { orphan, target } = pair;
  const id = orphan.id;

  // The confirmation belongs to the pair it was asked for: another pair never inherits it.
  const [confirmingDelete, setConfirmingDelete] = useState<string | null>(null);
  if (confirmingDelete !== null && confirmingDelete !== id) setConfirmingDelete(null);

  // The pair whose picked target's proposal is still loading: accepting now
  // would accept the proposal for the target it had before.
  const [changingFor, setChangingFor] = useState<string | null>(null);
  const changing = changingFor === id;
  const pickTarget = async (targetId: string) => {
    setChangingFor(id);
    try {
      await state.changeTarget(id, targetId);
    } finally {
      setChangingFor((now) => (now === id ? null : now));
    }
  };
  const proposedHeaderId = useId();

  const verdictLabel: Record<ProposalVerdict, string> = {
    patched: t('detail.verdicts.patched'),
    ai: t('detail.verdicts.ai'),
    carried: t('detail.verdicts.carried'),
    kept: t('detail.verdicts.kept'),
    'needs-review': t('detail.verdicts.needsReview'),
    'already-updated': t('detail.verdicts.alreadyUpdated'),
  };
  const reasonLabel: Record<ProposalReason, string> = {
    'spelling-not-found': t('detail.reasons.spellingNotFound'),
    'count-mismatch': t('detail.reasons.countMismatch'),
    ambiguous: t('detail.reasons.ambiguous'),
    'plural-crossing': t('detail.reasons.pluralCrossing'),
    lqa: t('detail.reasons.lqa'),
    'text-changed': t('detail.reasons.textChanged'),
    'no-ai': t('detail.reasons.noAi'),
    'not-translatable': t('detail.reasons.notTranslatable'),
  };

  const decisions = state.decisionsFor(pair);
  // The server refuses an accept that would write an empty text, so the
  // buttons wait while the accept they start would write one.
  const acceptBlocked = hasEmptyText(decisions);
  const retranslateDecisions = state.decisionsFor(pair, { retranslateAll: true });
  const retranslateBlocked =
    hasEmptyText(retranslateDecisions) ||
    // Every language keeps its own text, so there is nothing for the AI to write.
    !Object.values(retranslateDecisions).some((decision) => decision.kind === 'ai');
  const edits = state.edits[id];

  const canAccept = target !== undefined && !held && !changing && !acceptBlocked;
  const canRetranslate =
    target !== undefined && !held && !changing && aiAvailable && !retranslateBlocked;
  const actions: OrphanPairActions = {
    accept: () => {
      if (canAccept) void state.accept(id);
    },
    retranslateAll: () => {
      if (canRetranslate) void state.accept(id, { retranslateAll: true });
    },
    skip: () => {
      if (!held) state.skip(id);
    },
    requestDelete: () => {
      if (!held) setConfirmingDelete(id);
    },
  };
  useImperativeHandle(actionsRef, () => actions);

  let translations: ReactNode;
  if (target === undefined) {
    translations = <p className="text-sm text-muted-foreground">{t('detail.pickTargetHint')}</p>;
  } else if (pair.proposals.length === 0) {
    translations = <p className="text-sm text-muted-foreground">{t('queue.noTranslations')}</p>;
  } else {
    translations = (
      <Table aria-label={t('detail.translations')}>
        {/* Column headers for assistive technology; the section heading names the table on screen. */}
        <TableHeader className="[&_tr]:border-0">
          <TableRow className="hover:bg-transparent">
            <TableHead className="h-0 p-0">
              <span className="sr-only">{t('detail.columns.language')}</span>
            </TableHead>
            <TableHead className="h-0 p-0">
              <span className="sr-only">{t('detail.columns.orphanText')}</span>
            </TableHead>
            <TableHead id={proposedHeaderId} className="h-0 p-0">
              <span className="sr-only">{t('detail.columns.proposedText')}</span>
            </TableHead>
            <TableHead className="h-0 p-0">
              <span className="sr-only">{t('detail.columns.outcome')}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {pair.proposals.map((proposal) => {
            const view = rowView(
              proposal,
              decisions[proposal.language],
              pair.changeClass,
              aiAvailable,
            );
            return (
              <ProposalRow
                key={proposal.language}
                proposal={proposal}
                view={view}
                verdictLabel={verdictLabel[view.verdict]}
                reasonLabel={view.reason === undefined ? undefined : reasonLabel[view.reason]}
                edit={edits?.[proposal.language]}
                toggleLocked={state.orphanWinsDefault}
                proposedHeaderId={proposedHeaderId}
                onEdit={(text) => state.setEdit(id, proposal.language, text)}
                onToggle={() => state.toggleUseOrphan(id, proposal.language)}
              />
            );
          })}
        </TableBody>
      </Table>
    );
  }

  return (
    <div className="space-y-5" data-testid="orphan-pair-detail">
      <section>
        <h3 className={HEADING}>{t('detail.sourceChange')}</h3>
        <OrphanSourceDiff
          oldText={orphan.sourceText}
          newText={target?.sourceText}
          numberChanges={pair.numberChanges}
        />
      </section>

      <section>
        <h3 className={HEADING}>{t('detail.became')}</h3>
        <div className="flex items-start gap-3">
          {target === undefined ? (
            <p className="min-w-0 flex-1 text-sm text-muted-foreground">
              {pair.group === 'not-paired'
                ? t('queue.groups.notPaired')
                : t('queue.groups.noMatch')}
            </p>
          ) : (
            <div className="min-w-0 flex-1" data-testid="orphan-target">
              {target.textKey !== undefined && target.textKey !== '' && (
                <span className="block truncate font-mono text-[11px] text-muted-foreground">
                  {target.textKey}
                </span>
              )}
              <p className="whitespace-pre-wrap break-words text-sm">{target.sourceText}</p>
            </div>
          )}
          <div className="flex shrink-0 items-center gap-2">
            {target !== undefined && pair.matchReason === 'same-key' && (
              <Badge variant="outline">{t('queue.sameKey')}</Badge>
            )}
            {typeof target?.similarity === 'number' && (
              <span className="text-xs tabular-nums text-muted-foreground">
                {percent(target.similarity)}
              </span>
            )}
            <OrphanTargetPicker
              key={id}
              projectId={projectId}
              orphanId={id}
              currentTargetId={target?.id}
              primary={target === undefined}
              disabled={held}
              onPick={(targetId) => void pickTarget(targetId)}
            />
          </div>
        </div>
      </section>

      <section>
        <h3 className={HEADING}>{t('detail.translations')}</h3>
        {translations}
      </section>

      <div
        className="flex flex-wrap items-center gap-2 border-t border-border pt-3"
        data-tour={held ? 'orphan-practice-actions' : undefined}
      >
        {/* Without a target there is nothing to accept: the pair offers Skip and Delete. */}
        {target !== undefined && (
          <>
            <Button
              size="sm"
              onClick={actions.accept}
              disabled={!canAccept}
              aria-keyshortcuts="Enter"
              data-testid={`orphan-accept-${id}`}
            >
              {t('detail.actions.accept')}
              <Kbd>↵</Kbd>
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={actions.retranslateAll}
              disabled={!canRetranslate}
              aria-keyshortcuts="R"
              data-testid={`orphan-retranslate-${id}`}
            >
              {t('detail.actions.retranslateAll')}
              <Kbd>R</Kbd>
            </Button>
          </>
        )}
        <Button
          size="sm"
          variant="ghost"
          onClick={actions.skip}
          disabled={held}
          aria-keyshortcuts="S"
          data-testid={`orphan-skip-${id}`}
        >
          {t('detail.actions.skip')}
          <Kbd>S</Kbd>
        </Button>
        <Button
          size="sm"
          variant="destructive"
          className="ml-auto"
          onClick={actions.requestDelete}
          disabled={held}
          aria-keyshortcuts="Delete"
          data-testid={`orphan-delete-${id}`}
        >
          {t('detail.actions.delete')}
          <Kbd>{t('detail.deleteKey')}</Kbd>
        </Button>
      </div>

      <ConfirmSheet
        open={confirmingDelete === id}
        onOpenChange={(open) => {
          if (!open) setConfirmingDelete(null);
        }}
        side="bottom"
        contentClassName="max-w-md mx-auto rounded-t-xl"
        title={t('confirmDelete.title')}
        description={t('confirmDelete.body')}
        cancelLabel={t('actions.cancel')}
        confirmLabel={t('actions.delete')}
        confirmTestId="orphan-delete-confirm"
        onConfirm={() => {
          setConfirmingDelete(null);
          void state.deleteOrphan(id);
        }}
      />
    </div>
  );
}
