import {
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlignLeft,
  Check,
  CheckCheck,
  CircleStop,
  FileInput,
  History,
  Info,
  Loader2,
  Pencil,
  Rows2,
  Sparkles,
  Undo2,
  X,
  type LucideIcon,
} from 'lucide-react';
import type {
  LanguageProposal,
  OrphanAcceptDecision,
  OrphanAiDraft,
  OrphanChangeClass,
  OrphanReviewPair,
  NumberChange,
  ProposalReason,
  ProposalVerdict,
} from '@zercade-dev/narn-shared';
import { cn } from '@/lib/utils';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { ConfirmSheet } from '../ui/confirm-sheet';
import { LangCode } from '../ui/lang-code-chip';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table';
import { Textarea } from '../ui/textarea';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';
import { languageName } from '../../lib/language-name.js';
import { useUiSettings, type OrphanDiffLayout } from '../../stores/ui-settings-store.js';
import { useViewStore } from '../../stores/view-store.js';
import { percentFormatter } from './OrphanQueue.js';
import { OrphanSourceDiff } from './OrphanSourceDiff.js';
import { OrphanTargetPicker } from './OrphanTargetPicker.js';
import { OrphanTextDiff } from './OrphanTextDiff.js';
import {
  chosenDraft,
  defaultTextFor,
  hasEmptyText,
  pickState,
  type OrphanReviewState,
} from './use-orphan-review.js';

export interface OrphanPairDetailProps {
  projectId: string;
  pair: OrphanReviewPair;
  state: OrphanReviewState;
  /** The Orphans tour holds this orphan: nothing here may accept, delete or re-pair it. */
  held: boolean;
  /** An AI-capable module is enabled, so AI drafts can be made. */
  aiAvailable: boolean;
  /** Display names of the modules, by id, for saying which one wrote a draft. */
  moduleNames?: ReadonlyMap<string, string>;
  /** Receives the pair's actions, so keyboard shortcuts obey the same blocks as the buttons. */
  actionsRef?: Ref<OrphanPairActions>;
}

/**
 * The pair's actions as its buttons run them. Each does nothing while its
 * button is disabled.
 */
export interface OrphanPairActions {
  accept(): void;
  /**
   * Turns the rows into a pick list for AI drafts, the rows that need AI
   * ticked; while the list is open, drafts the ticked rows.
   */
  generate(): void;
  /** Closes the pick list without drafting; true when one was open. */
  cancelPick(): boolean;
  skip(): void;
  /** Opens the delete confirmation. */
  requestDelete(): void;
}

const HEADING = 'mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground';

/** What a row shows: the proposal's verdict, its AI draft, or the person's own edit. */
type RowVerdict = ProposalVerdict | 'ai-draft' | 'edited';

/** The order the legend lists the verdicts in. */
const VERDICT_ORDER: RowVerdict[] = [
  'patched',
  'needs-review',
  'ai',
  'ai-draft',
  'carried',
  'kept',
  'already-updated',
  'edited',
];

/** The language badge's colours: one per verdict family. */
const VERDICT_TONE: Record<RowVerdict, string> = {
  patched: 'border-status-pass/40 bg-status-pass/15 text-status-pass',
  'needs-review': 'border-status-warn/40 bg-status-warn/15 text-status-warn',
  ai: 'border-status-info/40 bg-status-info/15 text-status-info',
  'ai-draft': 'border-status-info/40 bg-status-info/15 text-status-info',
  carried: 'border-border bg-muted text-foreground',
  kept: 'border-dashed border-border bg-transparent text-muted-foreground',
  'already-updated': 'border-dashed border-border bg-transparent text-muted-foreground',
  edited: 'border-primary/40 bg-primary/15 text-primary',
};

/** Generate with AI while it is the next step: a fixed blue, apart from any theme's primary. */
const AI_LEAD = 'bg-blue-600 text-white hover:bg-blue-600/85';

/** The legend's dot for each verdict. */
const VERDICT_DOT: Record<RowVerdict, string> = {
  patched: 'bg-status-pass',
  'needs-review': 'bg-status-warn',
  ai: 'bg-status-info',
  'ai-draft': 'bg-status-info',
  carried: 'bg-muted-foreground',
  kept: 'border border-dashed border-muted-foreground',
  'already-updated': 'border border-dashed border-muted-foreground',
  edited: 'bg-primary',
};

/** The two verdicts that leave the imported text alone share a colour, and tell apart by icon. */
const VERDICT_ICON: Partial<Record<RowVerdict, LucideIcon>> = {
  'ai-draft': Sparkles,
  kept: FileInput,
  'already-updated': CheckCheck,
  edited: Pencil,
};

/** How one language's row reads, which depends on the person's choices. */
interface RowView {
  verdict: RowVerdict;
  reason?: ProposalReason;
  /** A kept row the person switched to the orphan's translation. */
  usesOrphan: boolean;
  /** The verdict of the proposal itself, which a row showing its AI draft goes back to. */
  baseVerdict: ProposalVerdict;
  /** The row's AI draft, when one was asked for and the person did not set it aside. */
  draft?: OrphanAiDraft;
  /** An AI row without a ready draft: accepting carries the orphan's text over for review. */
  undrafted?: boolean;
}

/**
 * A row the person edited reads as their edit. A kept row switched to the
 * orphan's translation reads as the proposal's alternative: what the source
 * change makes of that translation, worked out as for any other row. Any row
 * reads as its AI draft once the draft is ready, unless the person set it
 * aside. A row that needs AI reads as needing review when making the draft
 * failed; another row keeps its proposal.
 */
function rowView(
  proposal: LanguageProposal,
  decision: OrphanAcceptDecision | undefined,
  orphanChosen: boolean,
  discarded: boolean,
): RowView {
  const switchable = proposal.verdict === 'kept' && proposal.alternative !== undefined;
  const usesOrphan = switchable && orphanChosen && proposal.alternative !== undefined;
  const { verdict, reason } = usesOrphan ? proposal.alternative! : proposal;
  if (decision?.kind === 'text' && decision.edited === true) {
    return { verdict: 'edited', usesOrphan, baseVerdict: verdict };
  }
  const view: RowView = { verdict, reason, usesOrphan, baseVerdict: verdict };
  const draft = chosenDraft(proposal, orphanChosen, discarded);
  if (draft !== undefined) view.draft = draft;
  // An unedited ready draft is what the accept writes (edits returned above).
  if (draft?.state === 'ready') return { ...view, verdict: 'ai-draft', reason: undefined };
  if (verdict !== 'ai') return view;
  if (draft?.state === 'failed') return { ...view, verdict: 'needs-review', undrafted: true };
  return draft?.state === 'generating' ? view : { ...view, undrafted: true };
}

/**
 * The text a row ends up with as far as it is known now; null while its AI
 * draft is being made, and the orphan's text, carried over for review, for an
 * AI row without a draft.
 */
function shownText(proposal: LanguageProposal, view: RowView, edit: string | undefined) {
  if (edit !== undefined) return edit;
  if (view.verdict === 'ai-draft') return view.draft?.text ?? '';
  if (view.undrafted === true) return proposal.orphanText;
  if (view.verdict === 'ai' || view.draft?.state === 'generating') return null;
  if (view.usesOrphan) return proposal.alternative?.text ?? proposal.orphanText;
  return proposal.proposedText;
}

function Kbd({ children }: Readonly<{ children: string }>) {
  return (
    <kbd aria-hidden="true" className="ml-1 font-mono text-[10px] opacity-70">
      {children}
    </kbd>
  );
}

/** A small icon button with its name as a tooltip. */
function IconAction({
  label,
  tooltip,
  onClick,
  disabled,
  pressed,
  testId,
  buttonRef,
  children,
}: Readonly<{
  label: string;
  tooltip: string;
  onClick(): void;
  disabled?: boolean;
  /** Makes the button a toggle, shown pressed while on. */
  pressed?: boolean;
  testId: string;
  buttonRef?: Ref<HTMLButtonElement>;
  children: ReactNode;
}>) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            ref={buttonRef}
            size="icon-xs"
            variant="ghost"
            className={cn(
              'text-muted-foreground hover:text-foreground',
              pressed === true && 'bg-accent text-accent-foreground',
            )}
            onClick={onClick}
            disabled={disabled}
            aria-label={label}
            aria-pressed={pressed}
            data-testid={testId}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent side="top">{tooltip}</TooltipContent>
    </Tooltip>
  );
}

/**
 * The language code, coloured by what accepting does with the language. The
 * tooltip and the accessible name carry the verdict in words, so the colour
 * is never the only clue.
 */
function LanguageBadge({
  language,
  verdict,
  label,
  reason,
  hint,
}: Readonly<{
  language: string;
  verdict: RowVerdict;
  label: string;
  /** Why the proposal has its verdict, as a short phrase. */
  reason?: string;
  /** What accepting does, as a sentence, for a verdict without a reason. */
  hint?: string;
}>) {
  const { t } = useTranslation('orphans');
  const Icon = VERDICT_ICON[verdict];
  const values = { language: languageName(language), verdict: label };
  let name = t('detail.badgeLabel', values);
  if (reason !== undefined) name = t('detail.badgeLabelWithReason', { ...values, reason });
  else if (hint !== undefined) name = t('detail.badgeLabelWithHint', { ...values, hint });
  const detail = reason ?? hint;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={name}
            data-testid={`orphan-verdict-${language}`}
            data-verdict={verdict}
            className={cn(
              'inline-flex cursor-help items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-xs tracking-wide focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
              VERDICT_TONE[verdict],
            )}
          />
        }
      >
        <LangCode code={language} />
        {Icon && <Icon className="size-3" aria-hidden="true" />}
      </TooltipTrigger>
      <TooltipContent side="top" className="flex-col items-start gap-0.5 text-xs">
        <span className="font-medium">{label}</span>
        {detail !== undefined && <span>{detail}</span>}
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * A small info icon next to a flagged row's badge, its tooltip saying why the
 * row is flagged and, for a row without an AI draft, what accepting does.
 */
function ReasonInfo({
  language,
  reason,
  note,
}: Readonly<{ language: string; reason?: string; note?: string }>) {
  const { t } = useTranslation('orphans');
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={
              reason === undefined
                ? note
                : t('detail.reasonLabel', { language: languageName(language), reason })
            }
            aria-description={reason === undefined ? undefined : note}
            data-testid={`orphan-reason-${language}`}
            className="inline-flex cursor-help items-center rounded text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          />
        }
      >
        <Info className="size-3.5" aria-hidden="true" />
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-xs flex-col items-start gap-0.5 text-xs">
        {reason !== undefined && <span className="block first-letter:uppercase">{reason}</span>}
        {note !== undefined && <span className="block">{note}</span>}
      </TooltipContent>
    </Tooltip>
  );
}

interface ProposalRowProps {
  proposal: LanguageProposal;
  view: RowView;
  verdictLabel: string;
  /** Why the proposal has its verdict, as a short phrase. */
  reason: string | undefined;
  /** What accepting does, as a sentence, for a verdict without a reason. */
  hint: string | undefined;
  /** What the person typed over the proposal, when they did. */
  edit: string | undefined;
  /** What the editor opens with when there is no edit yet. */
  editorDefault: string;
  numberChanges: NumberChange[] | undefined;
  layout: OrphanDiffLayout;
  /** How the switch to the orphan's translation reads for this change. */
  useOrphanLabel: string;
  /** The session default decides every kept row, so a row's own switch waits for it. */
  toggleLocked: boolean;
  /** Why making the row's AI draft failed, for a row that keeps its proposal. */
  draftFailure?: string;
  /** What setting the AI draft aside goes back to; absent when the row shows no ready draft. */
  discardLabel?: string;
  /** The row's tick while the person picks rows to draft; absent outside the pick list. */
  pick?: RowPick;
  onEdit(text: string | undefined): void;
  onToggle(): void;
  onDiscard(): void;
}

/** A row in the pick list: a row without an old translation cannot be picked. */
interface RowPick {
  state: ReturnType<typeof pickState>;
  checked: boolean;
  onChange(checked: boolean): void;
}

/** The row's tick in the pick list, before its language badge. */
function PickBox({ language, pick }: Readonly<{ language: string; pick: RowPick }>) {
  const { t } = useTranslation('orphans');
  // A row that cannot be picked keeps the space, so the badges stay in line.
  if (pick.state === undefined) return <span className="size-4 shrink-0" aria-hidden="true" />;
  const name = t('detail.pick.row', { language: languageName(language) });
  if (pick.state === 'pickable') {
    return (
      <Checkbox
        checked={pick.checked}
        onCheckedChange={(checked) => pick.onChange(checked)}
        aria-label={name}
        data-testid={`orphan-pick-${language}`}
      />
    );
  }
  // A disabled control gets no pointer events, so the hover hangs on a wrapper.
  const why =
    pick.state === 'drafting' ? t('detail.pick.drafting') : t('detail.generateOff.notTranslatable');
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span className="inline-flex" data-testid={`orphan-pick-${pick.state}-${language}`} />
        }
      >
        <Checkbox
          checked={false}
          disabled
          aria-label={name}
          aria-description={why}
          data-testid={`orphan-pick-${language}`}
        />
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-xs text-xs">
        {why}
      </TooltipContent>
    </Tooltip>
  );
}

function ProposalRow({
  proposal,
  view,
  verdictLabel,
  reason,
  hint,
  edit,
  editorDefault,
  numberChanges,
  layout,
  useOrphanLabel,
  toggleLocked,
  draftFailure,
  discardLabel,
  pick,
  onEdit,
  onToggle,
  onDiscard,
}: Readonly<ProposalRowProps>) {
  const { t } = useTranslation('orphans');
  const { language } = proposal;

  // The editor opens on demand; cancelling puts back the edit it opened with.
  const [editing, setEditing] = useState(false);
  const [editBefore, setEditBefore] = useState<string | undefined>(undefined);
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const pencilRef = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  useEffect(() => {
    if (editing) {
      editorRef.current?.focus();
    } else if (returnFocus.current) {
      returnFocus.current = false;
      pencilRef.current?.focus();
    }
  }, [editing]);
  const open = () => {
    setEditBefore(edit);
    setEditing(true);
  };
  const close = () => {
    returnFocus.current = true;
    setEditing(false);
  };
  const cancel = () => {
    onEdit(editBefore);
    close();
  };

  const value = edit ?? editorDefault;
  const text = shownText(proposal, view, edit);
  let shown: ReactNode;
  if (editing) {
    shown = (
      <Textarea
        ref={editorRef}
        value={value}
        onChange={(e) => onEdit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return;
          e.preventDefault();
          e.stopPropagation();
          cancel();
        }}
        rows={2}
        className="min-h-9 py-1.5 text-sm"
        aria-label={t('detail.editLabel', { language: languageName(language) })}
        // An emptied text holds the accept back; the server refuses an empty text.
        aria-invalid={value === '' ? true : undefined}
        data-testid={`orphan-proposal-text-${language}`}
      />
    );
  } else if (text === null) {
    // The AI draft is being made.
    shown = (
      <p
        className="inline-flex items-center gap-1.5 text-xs italic text-muted-foreground"
        data-testid={`orphan-draft-generating-${language}`}
      >
        <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
        {t('detail.draftGenerating')}
      </p>
    );
  } else if (text === '') {
    shown = <span className="text-muted-foreground">—</span>;
  } else {
    shown = (
      <OrphanTextDiff
        oldText={proposal.orphanText === '' ? text : proposal.orphanText}
        newText={text}
        numberChanges={numberChanges}
        layout={layout}
        data-testid={`orphan-proposal-diff-${language}`}
      />
    );
  }

  // A text the import brought says so on hover, as its badge does.
  let textHint: string | undefined;
  if (!editing && view.verdict === 'kept') textHint = t('detail.textHints.kept');
  else if (!editing && view.verdict === 'already-updated') {
    textHint = t('detail.verdictHints.alreadyUpdated');
  }
  if (textHint !== undefined) {
    shown = (
      <Tooltip>
        <TooltipTrigger
          render={<div className="cursor-default" data-testid={`orphan-text-hint-${language}`} />}
        >
          {shown}
        </TooltipTrigger>
        <TooltipContent side="top" className="max-w-xs text-xs">
          {textHint}
        </TooltipContent>
      </Tooltip>
    );
  }

  // Only a target text of its own can give way to the orphan's, and only when the orphan has one.
  const switchable = proposal.verdict === 'kept' && proposal.alternative !== undefined;
  const flagged =
    (view.verdict === 'needs-review' || view.verdict === 'ai') && reason !== undefined;
  // Without an AI draft, accepting carries the orphan's text over for review;
  // the row says so on hover, next to why it needs AI.
  let note = view.undrafted === true && edit === undefined ? t('detail.noDraft') : undefined;
  if (note === undefined && edit === undefined) note = draftFailure;

  return (
    <TableRow data-testid={`orphan-proposal-${language}`} className="hover:bg-transparent">
      <TableHead scope="row" className="h-auto w-px whitespace-nowrap p-2 align-top font-normal">
        <span className="inline-flex items-center gap-1">
          {pick !== undefined && <PickBox language={language} pick={pick} />}
          <LanguageBadge
            language={language}
            verdict={view.verdict}
            label={verdictLabel}
            reason={reason}
            hint={hint}
          />
          {(flagged || note !== undefined) && (
            <ReasonInfo language={language} reason={flagged ? reason : undefined} note={note} />
          )}
        </span>
      </TableHead>
      <TableCell className="whitespace-normal align-top">{shown}</TableCell>
      <TableCell className="w-px whitespace-nowrap p-1 text-right align-top">
        <span className="inline-flex gap-0.5">
          {discardLabel !== undefined && edit === undefined && !editing && (
            <IconAction
              label={t('detail.badgeLabel', {
                language: languageName(language),
                verdict: discardLabel,
              })}
              tooltip={discardLabel}
              onClick={onDiscard}
              testId={`orphan-discard-draft-${language}`}
            >
              <Undo2 aria-hidden="true" />
            </IconAction>
          )}
          {switchable && (
            <IconAction
              // Named by its language, as the badge is: "German: use the old translation…".
              label={t('detail.badgeLabel', {
                language: languageName(language),
                verdict: useOrphanLabel,
              })}
              tooltip={useOrphanLabel}
              pressed={view.usesOrphan}
              onClick={() => {
                // The switch decides the row again, so an edit made before it is dropped.
                if (edit !== undefined) onEdit(undefined);
                setEditing(false);
                onToggle();
              }}
              disabled={toggleLocked}
              testId={`orphan-use-orphan-${language}`}
            >
              <History aria-hidden="true" />
            </IconAction>
          )}
          {editing ? (
            <>
              <IconAction
                label={t('detail.editDone')}
                tooltip={t('detail.editDone')}
                onClick={close}
                disabled={value === ''}
                testId={`orphan-edit-done-${language}`}
              >
                <Check aria-hidden="true" />
              </IconAction>
              <IconAction
                label={t('detail.editCancel')}
                tooltip={t('detail.editCancel')}
                onClick={cancel}
                testId={`orphan-edit-cancel-${language}`}
              >
                <X aria-hidden="true" />
              </IconAction>
            </>
          ) : (
            <IconAction
              label={t('detail.editLabel', { language: languageName(language) })}
              tooltip={t('detail.edit')}
              onClick={open}
              testId={`orphan-edit-${language}`}
              buttonRef={pencilRef}
            >
              <Pencil aria-hidden="true" />
            </IconAction>
          )}
        </span>
      </TableCell>
    </TableRow>
  );
}

/** Switches between the change shown inline and the old and new translations on separate lines. */
function DiffLayoutToggle() {
  const { t } = useTranslation('orphans');
  const stored = useUiSettings((s) => s.orphanDiffLayout);
  const setLayout = useUiSettings((s) => s.setOrphanDiffLayout);
  // A stored value this version does not know reads as the default.
  const layout: OrphanDiffLayout = stored === 'separate' ? 'separate' : 'inline';
  const options: Array<{ value: OrphanDiffLayout; label: string; Icon: LucideIcon }> = [
    { value: 'inline', label: t('detail.layout.inline'), Icon: AlignLeft },
    { value: 'separate', label: t('detail.layout.separate'), Icon: Rows2 },
  ];
  return (
    <div
      role="group"
      aria-label={t('detail.layout.label')}
      className="inline-flex gap-0.5"
      data-testid="orphan-diff-layout"
    >
      {options.map(({ value, label, Icon }) => (
        <IconAction
          key={value}
          label={label}
          tooltip={label}
          pressed={layout === value}
          onClick={() => setLayout(value)}
          testId={`orphan-diff-layout-${value}`}
        >
          <Icon aria-hidden="true" />
        </IconAction>
      ))}
    </div>
  );
}

/**
 * A control with the reason it is disabled as a tooltip. A disabled button
 * gets no pointer events, so the tooltip hangs on a wrapper that does. The
 * wrapper takes no focus: Enter on it would reach the accept shortcut.
 */
function DisabledReason({
  reason,
  testId = 'orphan-generate-reason',
  children,
}: Readonly<{ reason: string | undefined; testId?: string; children: ReactNode }>) {
  if (reason === undefined) return children;
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="inline-flex" data-testid={testId} />}>
        {children}
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-xs text-xs">
        {reason}
      </TooltipContent>
    </Tooltip>
  );
}

/** The verdicts in use on this pair, each with its colour and label. */
function VerdictLegend({
  verdicts,
  labels,
}: Readonly<{ verdicts: Set<RowVerdict>; labels: Record<RowVerdict, string> }>) {
  const { t } = useTranslation('orphans');
  const shown = VERDICT_ORDER.filter((verdict) => verdicts.has(verdict));
  if (shown.length === 0) return null;
  return (
    <ul
      className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground"
      aria-label={t('detail.legend')}
      data-testid="orphan-verdict-legend"
    >
      {shown.map((verdict) => {
        const Icon = VERDICT_ICON[verdict];
        return (
          <li key={verdict} className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className={cn('size-2 rounded-full', VERDICT_DOT[verdict])} />
            {labels[verdict]}
            {Icon && verdict !== 'edited' && <Icon className="size-3" aria-hidden="true" />}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The active pair of the orphan review: how the source text changed, the
 * entry the orphan became with a control to pick another, one row per
 * language with the orphan's translation, the proposed one and its verdict,
 * and the pair's actions. Accept, AI drafts and delete go through the
 * review state; delete asks first.
 */
export function OrphanPairDetail({
  projectId,
  pair,
  state,
  held,
  aiAvailable,
  moduleNames,
  actionsRef,
}: Readonly<OrphanPairDetailProps>) {
  const { t, i18n } = useTranslation('orphans');
  const percent = useMemo(() => percentFormatter(i18n.language), [i18n.language]);
  const { orphan, target } = pair;
  const id = orphan.id;
  // The detail scrolls on its own: another orphan opens at its top.
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    scrollRef.current?.scrollTo?.({ top: 0 });
  }, [id]);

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
  const verdictLabel: Record<RowVerdict, string> = {
    patched: t('detail.verdicts.patched'),
    ai: t('detail.verdicts.ai'),
    'ai-draft': t('detail.verdicts.aiDraft'),
    carried: t('detail.verdicts.carried'),
    kept: t('detail.verdicts.kept'),
    'needs-review': t('detail.verdicts.needsReview'),
    'already-updated': t('detail.verdicts.alreadyUpdated'),
    edited: t('detail.verdicts.edited'),
  };
  // A verdict without a reason gets a sentence saying what accepting does.
  const verdictHint: Partial<Record<RowVerdict, string>> = {
    patched: t('detail.verdictHints.patched'),
    ai: t('detail.verdictHints.ai'),
    'ai-draft': t('detail.verdictHints.aiDraft'),
    carried: t('detail.verdictHints.carried'),
    kept: t('detail.verdictHints.kept'),
    'already-updated': t('detail.verdictHints.alreadyUpdated'),
    edited: t('detail.verdictHints.edited'),
  };
  // What the switch does depends on the change: after a cosmetic one the old
  // translation fits as it is, after any other it is updated for the new source.
  const useOrphanLabel: Record<OrphanChangeClass, string> = {
    cosmetic: t('detail.useOldTranslation.cosmetic'),
    'numbers-only': t('detail.useOldTranslation.numbers'),
    text: t('detail.useOldTranslation.text'),
  };
  // Setting a ready AI draft aside goes back to the row's own proposal.
  const discardLabel: Record<ProposalVerdict, string> = {
    patched: t('detail.discardDraft.patched'),
    carried: t('detail.discardDraft.carried'),
    'needs-review': t('detail.discardDraft.needsReview'),
    'already-updated': t('detail.discardDraft.alreadyUpdated'),
    kept: t('detail.discardDraft.kept'),
    ai: t('detail.discardDraft.ai'),
  };
  const reasonLabel: Record<ProposalReason, string> = {
    'spelling-not-found': t('detail.reasons.spellingNotFound'),
    'count-mismatch': t('detail.reasons.countMismatch'),
    ambiguous: t('detail.reasons.ambiguous'),
    'plural-crossing': t('detail.reasons.pluralCrossing'),
    'unknown-number': t('detail.reasons.unknownNumber'),
    lqa: t('detail.reasons.lqa'),
    'text-changed': t('detail.reasons.textChanged'),
    'not-translatable': t('detail.reasons.notTranslatable'),
  };

  const decisions = state.decisionsFor(pair);
  // The server refuses an accept that would write an empty text, so the
  // button waits while the accept it starts would write one.
  const acceptBlocked = hasEmptyText(decisions);
  const edits = state.edits[id];
  const orphanChosen = state.useOrphanFor[id];
  const discarded = state.discardedDrafts[id];
  const chosenFor = (language: string) =>
    state.orphanWinsDefault || (orphanChosen?.has(language) ?? false);
  const pickStates = new Map(pair.proposals.map((p) => [p.language, pickState(p, target)]));
  const pickable = pair.proposals
    .map((p) => p.language)
    .filter((language) => pickStates.get(language) === 'pickable');
  const generating = [...pickStates.values()].includes('drafting');
  // Per pair: a stop still on its way for one pair leaves the next pair's Stop alone.
  const [stoppingId, setStoppingId] = useState<string | null>(null);
  // A run drafts up to 40 orphans together: Stop ends them all, and says so.
  const stopCount = generating ? state.draftRunOrphanCount(id) : 0;
  const noAiPass = [...pickStates.values()].includes('no-ai');

  // The pick list of rows to draft belongs to the pair it was opened for:
  // another orphan, or this one paired with another target, closes it.
  const pickKey = `${id}\0${target?.id ?? ''}`;
  const [picking, setPicking] = useState<{ key: string; checked: Set<string> } | null>(null);
  if (picking !== null && picking.key !== pickKey) setPicking(null);
  const picked = picking === null ? null : pickable.filter((lang) => picking.checked.has(lang));
  const setChecked = (languages: string[], on: boolean) =>
    setPicking((now) => {
      if (now === null) return now;
      const checked = new Set(now.checked);
      for (const language of languages) {
        if (on) checked.add(language);
        else checked.delete(language);
      }
      return { ...now, checked };
    });

  const canAccept =
    target !== undefined && !held && !changing && !acceptBlocked && picking === null;
  const canGenerate =
    target !== undefined && !held && !changing && aiAvailable && pickable.length > 0;
  const canConfirm = canGenerate && picked !== null && picked.length > 0;
  // While a row still needs AI, Generate is the next step and leads; once
  // drafted, Accept takes the lead back.
  const needsAi = pair.proposals.some(
    (proposal) =>
      rowView(
        proposal,
        decisions[proposal.language],
        chosenFor(proposal.language),
        discarded?.has(proposal.language) ?? false,
      ).verdict === 'ai',
  );
  const generateLeads = needsAi && aiAvailable;
  // Why generating is off, when the pair itself is the reason.
  let generateOff: string | undefined;
  if (!aiAvailable) generateOff = t('detail.generateOff.noAi');
  else if (pickable.length === 0) {
    if (noAiPass) generateOff = t('detail.generateOff.notTranslatable');
    else if (generating) generateOff = t('detail.generateOff.generating');
    else generateOff = t('detail.generateOff.nothing');
  }
  // Who wrote a draft, for its badge: the module and model, through Freeway when it was.
  const draftHint = (draft: OrphanAiDraft | undefined): string | undefined => {
    if (draft?.moduleId === undefined) return undefined;
    const name = moduleNames?.get(draft.moduleId) ?? draft.moduleId;
    const source = draft.model === undefined ? name : `${name} · ${draft.model}`;
    const by =
      draft.freewayTier === undefined
        ? t('detail.draftBy', { source })
        : t('detail.draftByFreeway', { source });
    return draft.largeRewrite === true ? `${by} ${t('detail.draftLargeRewrite')}` : by;
  };
  const setView = useViewStore((s) => s.setView);
  const layoutSetting = useUiSettings((s) => s.orphanDiffLayout);
  const layout: OrphanDiffLayout = layoutSetting === 'separate' ? 'separate' : 'inline';
  const actions: OrphanPairActions = {
    accept: () => {
      if (canAccept) void state.accept(id);
    },
    generate: () => {
      if (picking === null) {
        // The rows that need AI and have no draft yet start ticked; once all of
        // them have one, they all start ticked to draft again. Any other row
        // can be ticked by hand.
        if (canGenerate) {
          const missing = state.draftLanguagesFor(pair, { missingOnly: true });
          const checked = missing.length > 0 ? missing : state.draftLanguagesFor(pair);
          setPicking({ key: pickKey, checked: new Set(checked) });
        }
        return;
      }
      if (!canConfirm) return;
      setPicking(null);
      void state.generate(id, picked);
    },
    cancelPick: () => {
      if (picking === null) return false;
      setPicking(null);
      return true;
    },
    skip: () => {
      if (held) return;
      setPicking(null);
      state.skip(id);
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
    const rows = pair.proposals.map((proposal) => {
      const chosen = chosenFor(proposal.language);
      const setAside = discarded?.has(proposal.language) ?? false;
      return {
        proposal,
        chosen,
        setAside,
        view: rowView(proposal, decisions[proposal.language], chosen, setAside),
      };
    });
    translations = (
      <>
        <VerdictLegend
          verdicts={new Set(rows.map(({ view }) => view.verdict))}
          labels={verdictLabel}
        />
        <Table aria-label={t('detail.translations')}>
          {/* Column headers for assistive technology; the section heading names the table on screen. */}
          <TableHeader className="[&_tr]:border-0">
            <TableRow className="hover:bg-transparent">
              <TableHead className="h-0 p-0">
                <span className="sr-only">{t('detail.columns.language')}</span>
              </TableHead>
              <TableHead className="h-0 p-0">
                <span className="sr-only">{t('detail.columns.result')}</span>
              </TableHead>
              <TableHead className="h-0 p-0">
                <span className="sr-only">{t('detail.columns.edit')}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(({ proposal, chosen, setAside, view }) => {
              const { language } = proposal;
              // A failed draft on a row that needs AI says why it failed where
              // the reason would be; any other row keeps its proposal and says so.
              const draftError =
                view.draft?.state === 'failed'
                  ? (view.draft.error ?? t('detail.draftFailed'))
                  : undefined;
              const failed = draftError !== undefined && view.undrafted === true;
              let reason = view.reason === undefined ? undefined : reasonLabel[view.reason];
              if (failed) reason = draftError;
              let hint = reason === undefined ? verdictHint[view.verdict] : undefined;
              if (view.verdict === 'ai-draft') hint = draftHint(view.draft) ?? hint;
              return (
                <ProposalRow
                  // Per pair, so an editor left open never carries over to the next pair.
                  key={`${id}:${proposal.language}`}
                  proposal={proposal}
                  view={view}
                  verdictLabel={verdictLabel[view.verdict]}
                  reason={reason}
                  hint={hint}
                  edit={edits?.[proposal.language]}
                  editorDefault={defaultTextFor(proposal, chosen, setAside)}
                  numberChanges={pair.numberChanges}
                  layout={layout}
                  useOrphanLabel={useOrphanLabel[pair.changeClass ?? 'text']}
                  toggleLocked={state.orphanWinsDefault}
                  draftFailure={
                    draftError !== undefined && !failed
                      ? t('detail.draftFailedKeeps', { error: draftError })
                      : undefined
                  }
                  discardLabel={
                    view.verdict === 'ai-draft' ? discardLabel[view.baseVerdict] : undefined
                  }
                  pick={
                    picking === null
                      ? undefined
                      : {
                          state: pickStates.get(language),
                          checked: picking.checked.has(language),
                          onChange: (on) => setChecked([language], on),
                        }
                  }
                  onEdit={(text) => state.setEdit(id, language, text)}
                  onToggle={() => state.toggleUseOrphan(id, language)}
                  onDiscard={() => state.discardDraft(id, language)}
                />
              );
            })}
          </TableBody>
        </Table>
      </>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3" data-testid="orphan-pair-detail">
      {/* The text scrolls; the actions below it stay in view. */}
      <div
        ref={scrollRef}
        className="min-h-0 flex-1 space-y-5 overflow-y-auto pr-2"
        data-testid="orphan-detail-scroll"
      >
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
          {/* The controls follow the text, so the eye finds them where it stops reading. */}
          <div className="flex items-start gap-3">
            {target === undefined ? (
              <p className="min-w-0 text-sm text-muted-foreground">
                {pair.group === 'not-paired'
                  ? t('queue.groups.notPaired')
                  : t('queue.groups.noMatch')}
              </p>
            ) : (
              <div className="min-w-0" data-testid="orphan-target">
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

        {target !== undefined && !aiAvailable && (
          <p
            role="note"
            className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-border bg-muted/50 px-3 py-2 text-xs text-muted-foreground"
            data-testid="orphan-no-ai-notice"
          >
            <Info className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{t('detail.noAiNotice')}</span>
            <button
              type="button"
              className="text-primary underline-offset-4 hover:underline"
              onClick={() => setView('global-config')}
              data-testid="orphan-no-ai-config-link"
            >
              {t('detail.noAiNoticeLink')}
            </button>
          </p>
        )}

        <section>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {picking !== null && picked !== null && pickable.length > 0 && (
                <Checkbox
                  className="mb-1"
                  checked={picked.length === pickable.length}
                  indeterminate={picked.length > 0 && picked.length < pickable.length}
                  onCheckedChange={(on) => setChecked(pickable, on)}
                  aria-label={t('detail.pick.all')}
                  data-testid="orphan-pick-all"
                />
              )}
              <h3 className={HEADING}>{t('detail.translations')}</h3>
            </div>
            {target !== undefined && pair.proposals.length > 0 && <DiffLayoutToggle />}
          </div>
          {translations}
        </section>
      </div>

      <div
        className="flex shrink-0 flex-wrap items-center gap-2 border-t border-border pt-3"
        data-tour={held ? 'orphan-practice-actions' : undefined}
      >
        {/* Without a target there is nothing to accept: the pair offers Skip and Delete. */}
        {target !== undefined && (
          <>
            <DisabledReason
              reason={picking === null ? undefined : t('detail.acceptOff.picking')}
              testId="orphan-accept-reason"
            >
              <Button
                size="sm"
                variant={generateLeads ? 'outline' : 'default'}
                onClick={actions.accept}
                disabled={!canAccept}
                aria-keyshortcuts="Enter"
                data-testid={`orphan-accept-${id}`}
              >
                {t('detail.actions.accept')}
                <Kbd>↵</Kbd>
              </Button>
            </DisabledReason>
            {picking === null ? (
              <DisabledReason reason={canGenerate ? undefined : generateOff}>
                <Button
                  size="sm"
                  variant={generateLeads ? 'default' : 'outline'}
                  className={generateLeads ? AI_LEAD : undefined}
                  onClick={actions.generate}
                  disabled={!canGenerate}
                  aria-keyshortcuts="R"
                  data-testid={`orphan-generate-${id}`}
                >
                  <Sparkles aria-hidden="true" />
                  {t('detail.actions.generate')}
                  <Kbd>R</Kbd>
                </Button>
              </DisabledReason>
            ) : (
              <>
                <DisabledReason reason={canGenerate ? undefined : generateOff}>
                  <Button
                    size="sm"
                    onClick={actions.generate}
                    disabled={!canConfirm}
                    aria-keyshortcuts="R"
                    data-testid={`orphan-generate-confirm-${id}`}
                  >
                    <Sparkles aria-hidden="true" />
                    {t('detail.actions.generatePicked', { number: picked?.length ?? 0 })}
                    <Kbd>R</Kbd>
                  </Button>
                </DisabledReason>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => actions.cancelPick()}
                  aria-keyshortcuts="Escape"
                  data-testid={`orphan-generate-cancel-${id}`}
                >
                  {t('actions.cancel')}
                  <Kbd>{t('detail.cancelKey')}</Kbd>
                </Button>
              </>
            )}
          </>
        )}
        {/* A draft that takes too long, or waits on a module that cannot serve, can be stopped. */}
        {generating && !held && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setStoppingId(id);
              void state.stopDrafts(id).finally(() => setStoppingId(null));
            }}
            disabled={stoppingId === id}
            data-testid={`orphan-stop-drafts-${id}`}
          >
            <CircleStop aria-hidden="true" />
            {stopCount > 1
              ? t('detail.actions.stopDraftsShared', { count: stopCount })
              : t('detail.actions.stopDrafts')}
          </Button>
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
