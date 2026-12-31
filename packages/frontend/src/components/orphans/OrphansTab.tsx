import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CheckCheck,
  Link2Off,
  ListX,
  RefreshCw,
  Settings2,
  Sparkles,
  Trash2,
  WandSparkles,
} from 'lucide-react';
import {
  FREEWAY_MODULE_ID,
  type OrphanAiOptions,
  type OrphanReviewPair,
} from '@zercade-dev/narn-shared';
import { toast } from '@/lib/toast';
import { errorMessage } from '@/lib/utils';
import { PracticeRecoverRefusedError, recoverPracticeOrphan } from '../../lib/tour/orphan-sim.js';
import { useModules, useConfiguredModels } from '../../hooks/use-modules.js';
import { useFreewayStatus } from '../../hooks/use-freeway-usable.js';
import {
  basesWithInstances,
  firstUnaskedModuleId,
  isOfferableModule,
  COST_TIER_ORDER,
} from '../../lib/module-options.js';
import { useProjectStore } from '../../stores/project-store.js';
import { useUiSettings } from '../../stores/ui-settings-store.js';
import { Button } from '../ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { Checkbox } from '../ui/checkbox';
import { ConfirmSheet } from '../ui/confirm-sheet';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';
import { AiRunOptionsFields } from '../config/AiRunOptionsFields.js';
import { OrphanQueue } from './OrphanQueue.js';
import { OrphanPairDetail, type OrphanPairActions } from './OrphanPairDetail.js';
import { useOrphanReview, type OrphanReviewState } from './use-orphan-review.js';

interface OrphansTabProps {
  projectId: string;
}

/** Stable empty reference, so the module-configs selector never re-renders. */
const NO_MODULE_CONFIGS: Record<string, never> = {};

/** Fields where a key is text being typed, never a shortcut; editable content is caught separately. */
const TEXT_ENTRY = 'input, textarea, select';
/**
 * Controls that act on Enter (and Space) themselves: a shortcut on Enter too
 * would run the action twice. Other keys still reach the shortcuts.
 */
const ACTIVATES_ON_ENTER = 'button, a[href], [role="button"], [role="checkbox"], [role="switch"]';
/** Open popups own the keyboard: dialogs and sheets, menus and listboxes. */
const OPEN_POPUP = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';

/**
 * What accepting the whole Numbers only group does: translations patched,
 * AI drafts written, of which `picked` on rows the person asked to draft
 * though they need no AI, languages carried over marked for review, and
 * `toReview` drafts that go to manual review: all of them when
 * `draftsToReview` is on, else those that rewrote too much.
 */
function numbersOnlyOutcome(
  pairs: OrphanReviewPair[],
  state: OrphanReviewState,
  draftsToReview: boolean,
): { patched: number; drafts: number; picked: number; flagged: number; toReview: number } {
  let patched = 0;
  let drafts = 0;
  let picked = 0;
  let flagged = 0;
  let toReview = 0;
  for (const pair of pairs) {
    const decisions = state.decisionsFor(pair);
    for (const proposal of pair.proposals) {
      const decision = decisions[proposal.language];
      if (decision?.kind === 'ai') flagged += 1;
      else if (decision?.kind === 'text' && decision.provenance !== undefined) {
        drafts += 1;
        if (draftsToReview || proposal.aiDraft?.largeRewrite === true) toReview += 1;
        if (proposal.verdict !== 'ai' && proposal.alternative?.verdict !== 'ai') picked += 1;
      } else if (proposal.verdict === 'patched') patched += 1;
    }
  }
  return { patched, drafts, picked, flagged, toReview };
}

/** A count shown on an icon button, so the button stays small. */
function Count({ value }: Readonly<{ value: number }>) {
  return <span className="text-xs tabular-nums">{value}</span>;
}

/** A header button shown as an icon, with its name in a tooltip. */
function HeaderButton({
  tooltip,
  trigger,
}: Readonly<{ tooltip: ReactNode; trigger: React.ReactElement }>) {
  return (
    <Tooltip>
      <TooltipTrigger render={trigger} />
      <TooltipContent side="bottom" className="max-w-xs flex-col items-start gap-0.5">
        {tooltip}
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * The Orphans tab: the review workspace. A header bar with the progress and
 * the actions on many orphans at once, the queue on the left and the active
 * pair on the right. Keys move through the queue and act on the active pair
 * while no field has focus and no dialog is open.
 */
export function OrphansTab({ projectId }: Readonly<OrphansTabProps>) {
  const { t } = useTranslation('orphans');
  const { t: tTour } = useTranslation('guide-tour');
  const { t: tConfig } = useTranslation('config');

  const aiReviewPatched = useUiSettings((s) => s.orphanAiReviewPatched[projectId] ?? false);
  const setAiReviewPatched = useUiSettings((s) => s.setOrphanAiReviewPatched);
  const draftsToReview = useUiSettings((s) => s.orphanDraftsToReview[projectId] ?? true);
  const setDraftsToReview = useUiSettings((s) => s.setOrphanDraftsToReview);
  const modules = useModules();
  const configuredModels = useConfiguredModels();
  const freeway = useFreewayStatus();
  const freewayUsable = freeway.usable;
  // As the server picks: enabled globally, and active for this project (the
  // project's own switch wins over the global one).
  const projectModuleConfigs = useProjectStore(
    (s) => s.projects.find((p) => p.id === projectId)?.moduleConfigs ?? NO_MODULE_CONFIGS,
  );
  const realAiModules = useMemo(() => {
    const withInstances = basesWithInstances(modules);
    return modules
      .filter(
        (m) =>
          m.supportsAiRetranslate &&
          isOfferableModule(m, withInstances) &&
          m.enabled === true &&
          (projectModuleConfigs[m.id]?.active ?? m.active) !== false,
      )
      .sort((a, b) => COST_TIER_ORDER[a.costTier] - COST_TIER_ORDER[b.costTier]);
  }, [modules, projectModuleConfigs]);
  // AI options: the module the person last picked for this project, while it
  // is still offered; else the server's own default, the cheapest AI-capable
  // module. NARN Freeway is offered next to the real modules, never alone, and
  // only while a free bucket can serve: a Freeway with nothing to spend would
  // leave the drafts waiting on it.
  const aiModules = useMemo(
    () =>
      realAiModules.length === 0 || !freewayUsable
        ? realAiModules
        : [
            ...realAiModules,
            {
              id: FREEWAY_MODULE_ID,
              name: tConfig('routing.freewayLabel'),
              instanceable: false,
              enabled: true,
            },
          ],
    [realAiModules, freewayUsable, tConfig],
  );
  const remembered = useUiSettings((s) => s.orphanAiOptions[projectId]);
  const setRemembered = useUiSettings((s) => s.setOrphanAiOptions);
  // Until the modules (and, for Freeway, its status) are known, the pick is
  // kept as it is: a draft started meanwhile still uses it, and the server
  // refuses it if it cannot serve.
  const modulesLoaded = modules.length > 0;
  const unaskedId = firstUnaskedModuleId(realAiModules);
  const aiOptions = useMemo((): OrphanAiOptions => {
    // The server doesn't go to Freeway by itself. If only the instance made for
    // Freeway is there, Freeway is what may use its key without being asked.
    const unpicked =
      realAiModules.length > 0 && unaskedId === '' && freewayUsable
        ? { moduleId: FREEWAY_MODULE_ID }
        : {};
    const pickedId = remembered?.moduleId;
    if (pickedId === undefined) return unpicked;
    const known = pickedId === FREEWAY_MODULE_ID ? modulesLoaded && freeway.loaded : modulesLoaded;
    return !known || aiModules.some((m) => m.id === pickedId) ? (remembered ?? {}) : unpicked;
  }, [
    remembered,
    aiModules,
    realAiModules,
    unaskedId,
    freewayUsable,
    modulesLoaded,
    freeway.loaded,
  ]);
  const state = useOrphanReview(projectId, { aiReviewPatched, draftsToReview, aiOptions });
  const { review, loading, selectedId, heldId, practiceId } = state;
  const pairs = useMemo(() => review?.pairs ?? [], [review]);
  const pair = pairs.find((p) => p.orphan.id === selectedId) ?? null;
  const aiModuleId = aiOptions.moduleId ?? unaskedId;
  // The server also counts a module that somebody would have to pick first.
  const aiAvailable =
    (review?.aiAvailable ?? false) && (realAiModules.length === 0 || aiModuleId !== '');

  // Ticked for Delete selected; only orphans still in the review count.
  const [tickedIds, setTickedIds] = useState<Set<string>>(() => new Set());
  const ticked = useMemo(() => {
    const live = new Set<string>();
    for (const p of pairs)
      if (tickedIds.has(p.orphan.id) && p.orphan.id !== heldId) live.add(p.orphan.id);
    return live;
  }, [pairs, tickedIds, heldId]);
  const toggleTicked = useCallback((id: string) => {
    setTickedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const [confirmingBulkDelete, setConfirmingBulkDelete] = useState(false);
  const [confirmingUnmatched, setConfirmingUnmatched] = useState(false);

  // The bulk actions never reach the practice orphan the tour holds.
  const numbersOnly = pairs.filter((p) => p.group === 'numbers-only' && p.orphan.id !== heldId);
  const unmatched = pairs.filter((p) => p.group === 'no-match' && p.orphan.id !== heldId);
  const notPaired = review?.counts.notPaired ?? 0;
  const outcome = numbersOnlyOutcome(numbersOnly, state, draftsToReview);

  const moduleNames = useMemo(() => new Map(modules.map((m) => [m.id, m.name])), [modules]);
  const setAiOptions = useCallback(
    (options: OrphanAiOptions) => setRemembered(projectId, options),
    [projectId, setRemembered],
  );
  const handleAiModuleChange = useCallback(
    // The old module's model and effort do not carry over.
    (moduleId: string) => setAiOptions({ moduleId }),
    [setAiOptions],
  );
  // What the AI options button says: the module the drafts use, and its model.
  const aiModuleName = aiModules.find((m) => m.id === aiModuleId)?.name;
  const aiModel =
    aiModuleId === FREEWAY_MODULE_ID ? '' : aiOptions.model || (configuredModels[aiModuleId] ?? '');
  const aiChoice =
    aiModuleName !== undefined && aiModel !== '' ? `${aiModuleName} · ${aiModel}` : aiModuleName;

  // The tour's practice orphan: a banner, and one click puts it back.
  const [recovering, setRecovering] = useState(false);
  const { reload } = state;
  const handleRecoverPractice = useCallback(async () => {
    setRecovering(true);
    try {
      await recoverPracticeOrphan();
      toast.success(tTour('orphansTour.banner.recovered'));
    } catch (err) {
      toast.error(
        err instanceof PracticeRecoverRefusedError
          ? tTour('orphansTour.errors.recoverRefused')
          : errorMessage(err, tTour('orphansTour.errors.recover')),
      );
    } finally {
      setRecovering(false);
      void reload();
    }
  }, [reload, tTour]);

  // Keyboard: the shortcuts run the active pair's own actions, so they obey
  // the same blocks as its buttons.
  const actions = useRef<OrphanPairActions | null>(null);
  const { selectNext, selectPrev } = state;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A modified key belongs to the browser or another shortcut.
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest(TEXT_ENTRY)) return;
      if (target instanceof HTMLElement && target.isContentEditable) return;
      if (document.querySelector(OPEN_POPUP)) return;
      let run: (() => void) | undefined;
      if (e.key === 'ArrowDown' || e.code === 'KeyJ') run = selectNext;
      else if (e.key === 'ArrowUp' || e.code === 'KeyK') run = selectPrev;
      // Only moving may repeat: a held key must not accept, skip or start AI runs one after another.
      else if (e.repeat) return;
      else if (e.key === 'Escape') {
        // Escape closes the pick list of rows to draft, and is left alone otherwise.
        if (actions.current?.cancelPick() === true) e.preventDefault();
        return;
      } else if (e.key === 'Enter') {
        if (target?.closest(ACTIVATES_ON_ENTER)) return;
        run = () => actions.current?.accept();
      } else if (e.code === 'KeyR') run = () => actions.current?.generate();
      else if (e.code === 'KeyS') run = () => actions.current?.skip();
      else if (e.key === 'Delete') run = () => actions.current?.requestDelete();
      if (!run) return;
      e.preventDefault();
      run();
    };
    globalThis.addEventListener('keydown', onKey);
    return () => globalThis.removeEventListener('keydown', onKey);
  }, [selectNext, selectPrev]);

  const acceptAllHintId = useId();
  const aiReviewHintId = useId();
  const draftsToReviewHintId = useId();
  const orphanWinsHintId = useId();
  const acceptAllLabel = t('header.acceptAll', { count: numbersOnly.length });
  const bulkDeleteLabel = t('actions.bulkDelete', { count: ticked.size });
  const deleteUnmatchedLabel = t('header.deleteUnmatched', { count: unmatched.length });
  let acceptAllHint: string | null = null;
  if (numbersOnly.length > 0) {
    const patched = t('header.acceptAllPatches', { count: outcome.patched });
    const flagged = t('header.acceptAllCarriedForReview', { count: outcome.flagged });
    acceptAllHint =
      outcome.drafts > 0
        ? t('header.acceptAllHintWithDrafts', {
            patched,
            drafts: t('header.acceptAllWritesDrafts', { count: outcome.drafts }),
            flagged,
          })
        : t('header.acceptAllHint', { patched, flagged });
  }
  // Drafts on rows the person picked replace a patch or a carried text, which is worth saying.
  const pickedDraftsNote =
    numbersOnly.length > 0 && outcome.picked > 0
      ? t('header.acceptAllPickedDrafts', { count: outcome.picked })
      : null;
  const toReviewNote =
    numbersOnly.length > 0 && outcome.toReview > 0
      ? t('header.acceptAllDraftsToReview', { count: outcome.toReview })
      : null;

  // Generate AI drafts: for the ticked orphans when some are ticked, else for
  // the whole queue; each pair for its rows that need AI and have no draft.
  const draftScope = ticked.size > 0 ? pairs.filter((p) => ticked.has(p.orphan.id)) : pairs;
  const draftable = draftScope.filter(
    (p) => p.orphan.id !== heldId && state.draftLanguagesFor(p, { missingOnly: true }).length > 0,
  );
  const generateLabel =
    ticked.size > 0
      ? t('header.generateSelected', { count: draftable.length })
      : t('header.generateAll', { count: draftable.length });

  let body;
  if (review === null) {
    body = null;
  } else if (pairs.length === 0) {
    body = (
      <div className="flex flex-col items-center gap-2 py-10 text-center">
        <div className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <Link2Off className="size-5" />
        </div>
        <p className="text-sm font-medium">{t('emptyTitle')}</p>
        <p className="max-w-sm text-sm text-muted-foreground">{t('empty')}</p>
      </div>
    );
  } else {
    body = (
      <div className="flex min-h-0 gap-4">
        <div className="flex min-h-0 w-[280px] shrink-0 flex-col">
          <OrphanQueue
            pairs={pairs}
            selectedId={selectedId}
            onSelect={state.select}
            selectedForDelete={ticked}
            onToggleDelete={toggleTicked}
            heldId={heldId}
            practiceId={practiceId}
            query={state.query}
            onQuery={state.setQuery}
          />
        </div>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {pair !== null && (
            <OrphanPairDetail
              projectId={projectId}
              pair={pair}
              state={state}
              held={pair.orphan.id === heldId}
              aiAvailable={aiAvailable}
              moduleNames={moduleNames}
              actionsRef={actions}
            />
          )}
        </div>
      </div>
    );
  }

  return (
    // Shrinks to the height it is given, so its two panes scroll inside it.
    <Card className="min-h-0" data-testid="orphans-workspace">
      <CardHeader className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <CardTitle>{t('title')}</CardTitle>
          {review !== null && (
            <p
              className="text-sm tabular-nums text-muted-foreground"
              data-testid="orphans-progress"
            >
              {t('header.progress', { count: pairs.length, handled: state.handled })}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <HeaderButton
            tooltip={
              <>
                <span className="font-medium">{acceptAllLabel}</span>
                {acceptAllHint !== null && <span>{acceptAllHint}</span>}
                {pickedDraftsNote !== null && <span>{pickedDraftsNote}</span>}
                {toReviewNote !== null && <span>{toReviewNote}</span>}
              </>
            }
            trigger={
              <Button
                size="sm"
                onClick={() => void state.acceptAllNumbersOnly()}
                disabled={numbersOnly.length === 0}
                aria-label={acceptAllLabel}
                aria-describedby={acceptAllHint === null ? undefined : acceptAllHintId}
                data-testid="orphans-accept-all"
              >
                <CheckCheck aria-hidden="true" />
                <Count value={numbersOnly.length} />
              </Button>
            }
          />
          {acceptAllHint !== null && (
            <span id={acceptAllHintId} className="sr-only" data-testid="orphans-accept-all-hint">
              {acceptAllHint}
              {pickedDraftsNote !== null && ` ${pickedDraftsNote}`}
              {toReviewNote !== null && ` ${toReviewNote}`}
            </span>
          )}
          <HeaderButton
            tooltip={
              <>
                <span className="font-medium">{generateLabel}</span>
                <span>{aiAvailable ? t('header.generateHint') : t('detail.generateOff.noAi')}</span>
              </>
            }
            trigger={
              <Button
                size="sm"
                variant="outline"
                onClick={() => void state.generateMany(draftable.map((p) => p.orphan.id))}
                disabled={!aiAvailable || draftable.length === 0}
                aria-label={generateLabel}
                data-testid="orphans-generate-drafts"
              >
                <WandSparkles aria-hidden="true" />
                <Count value={draftable.length} />
              </Button>
            }
          />
          <HeaderButton
            tooltip={bulkDeleteLabel}
            trigger={
              <Button
                size="sm"
                variant="destructive"
                onClick={() => setConfirmingBulkDelete(true)}
                disabled={ticked.size === 0}
                aria-label={bulkDeleteLabel}
                data-testid="orphans-bulk-delete"
              >
                <Trash2 aria-hidden="true" />
                <Count value={ticked.size} />
              </Button>
            }
          />
          <HeaderButton
            tooltip={deleteUnmatchedLabel}
            trigger={
              <Button
                size="sm"
                variant="outline"
                onClick={() => setConfirmingUnmatched(true)}
                disabled={unmatched.length === 0}
                aria-label={deleteUnmatchedLabel}
                data-testid="orphans-delete-unmatched"
              >
                <ListX aria-hidden="true" />
                <Count value={unmatched.length} />
              </Button>
            }
          />
          <HeaderButton
            tooltip={t('actions.refresh')}
            trigger={
              <Button
                size="icon-sm"
                variant="outline"
                onClick={() => void reload()}
                disabled={loading}
                aria-label={t('actions.refresh')}
                data-testid="orphans-refresh"
              >
                <RefreshCw aria-hidden="true" />
              </Button>
            }
          />
          <Popover>
            <HeaderButton
              tooltip={t('aiOptions.label')}
              trigger={
                <PopoverTrigger
                  render={
                    <Button
                      size={aiChoice === undefined ? 'icon-sm' : 'sm'}
                      variant="outline"
                      className={aiChoice === undefined ? undefined : 'max-w-64'}
                      data-tour="orphans-ai-options"
                      aria-label={
                        aiChoice === undefined
                          ? t('aiOptions.label')
                          : t('aiOptions.labelWithChoice', { choice: aiChoice })
                      }
                      data-testid="orphans-ai-options"
                    />
                  }
                >
                  <Sparkles aria-hidden="true" />
                  {aiChoice !== undefined && (
                    <span className="truncate" data-testid="orphans-ai-choice">
                      {aiChoice}
                    </span>
                  )}
                </PopoverTrigger>
              }
            />
            <PopoverContent align="start" className="w-80 space-y-4 p-3">
              {modules.length > 0 && realAiModules.length === 0 ? (
                <p className="text-xs text-muted-foreground">{t('aiOptions.noModules')}</p>
              ) : (
                <AiRunOptionsFields
                  idPrefix="orphan-review-ai"
                  projectId={projectId}
                  modules={aiModules}
                  moduleId={aiModuleId}
                  model={aiOptions.model ?? ''}
                  reasoningEffort={aiOptions.reasoningEffort ?? ''}
                  onModuleChange={handleAiModuleChange}
                  onModelChange={(model) =>
                    setAiOptions({ ...aiOptions, moduleId: aiModuleId, model })
                  }
                  onReasoningEffortChange={(effort) =>
                    setAiOptions({
                      ...aiOptions,
                      moduleId: aiModuleId,
                      reasoningEffort: effort ?? undefined,
                    })
                  }
                  configuredModels={configuredModels}
                  moduleLabel={t('aiOptions.module')}
                  modelLabel={t('aiOptions.model')}
                  reasoningEffortLabel={t('aiOptions.reasoningEffort')}
                  modulePlaceholder={t('aiOptions.modulePlaceholder')}
                  hideModelFields={aiModuleId === FREEWAY_MODULE_ID}
                />
              )}
              {aiModuleId === FREEWAY_MODULE_ID && (
                <p className="text-xs text-muted-foreground" data-testid="orphans-ai-freeway-hint">
                  {t('aiOptions.freewayHint')}
                </p>
              )}
            </PopoverContent>
          </Popover>
          <Popover>
            <HeaderButton
              tooltip={t('settings.label')}
              trigger={
                <PopoverTrigger
                  render={
                    <Button
                      size="icon-sm"
                      variant="outline"
                      aria-label={t('settings.label')}
                      data-testid="orphans-settings"
                    />
                  }
                >
                  <Settings2 aria-hidden="true" />
                </PopoverTrigger>
              }
            />
            <PopoverContent align="start" className="w-80 space-y-3 p-3">
              <label className="flex items-start gap-2 text-sm">
                <Checkbox
                  className="mt-0.5"
                  checked={draftsToReview}
                  onCheckedChange={(on) => setDraftsToReview(projectId, on === true)}
                  aria-describedby={draftsToReviewHintId}
                  data-testid="orphans-drafts-to-review"
                />
                <span className="flex flex-col gap-0.5">
                  {t('header.draftsToReview')}
                  <span id={draftsToReviewHintId} className="text-xs text-muted-foreground">
                    {t('settings.draftsToReviewHint')}
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-2 text-sm">
                <Checkbox
                  className="mt-0.5"
                  checked={aiReviewPatched}
                  onCheckedChange={(on) => setAiReviewPatched(projectId, on === true)}
                  aria-describedby={aiReviewHintId}
                  data-testid="orphans-ai-review-patched"
                />
                <span className="flex flex-col gap-0.5">
                  {t('header.aiReviewPatched')}
                  <span id={aiReviewHintId} className="text-xs text-muted-foreground">
                    {t('settings.aiReviewPatchedHint')}
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-2 text-sm">
                <Checkbox
                  className="mt-0.5"
                  checked={state.orphanWinsDefault}
                  onCheckedChange={(on) => state.setOrphanWinsDefault(on === true)}
                  aria-describedby={orphanWinsHintId}
                  data-testid="orphans-orphan-wins"
                />
                <span className="flex flex-col gap-0.5">
                  {t('header.orphanWins')}
                  <span id={orphanWinsHintId} className="text-xs text-muted-foreground">
                    {t('settings.orphanWinsHint')}
                  </span>
                </span>
              </label>
            </PopoverContent>
          </Popover>
        </div>
      </CardHeader>
      <CardContent className="flex min-h-0 flex-col gap-4">
        {practiceId !== null && (
          <div
            role="status"
            data-testid="orphan-practice-banner"
            data-tour="orphan-practice-banner"
            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted p-3 text-sm"
          >
            <p>{tTour('orphansTour.banner.text')}</p>
            <Button
              size="sm"
              onClick={() => void handleRecoverPractice()}
              disabled={recovering}
              data-testid="orphan-practice-recover"
            >
              {tTour('orphansTour.actions.recover')}
            </Button>
          </div>
        )}

        {notPaired > 0 && (
          <p
            role="note"
            className="rounded-md border border-status-warn/40 bg-status-warn/10 p-3 text-sm"
            data-testid="orphans-not-paired-notice"
          >
            {t('notPaired', { count: notPaired })}
          </p>
        )}

        {body}
      </CardContent>

      <ConfirmSheet
        open={confirmingBulkDelete}
        onOpenChange={setConfirmingBulkDelete}
        side="bottom"
        contentClassName="max-w-md mx-auto rounded-t-xl"
        title={t('confirmDelete.bulkTitle')}
        description={t('confirmDelete.bulkBody', { count: ticked.size })}
        cancelLabel={t('actions.cancel')}
        confirmLabel={t('actions.delete')}
        cancelTestId="orphans-bulk-delete-cancel"
        confirmTestId="orphans-bulk-delete-confirm"
        onConfirm={() => {
          setConfirmingBulkDelete(false);
          const ids = [...ticked];
          setTickedIds(new Set());
          void state.deleteMany(ids);
        }}
      />

      <ConfirmSheet
        open={confirmingUnmatched}
        onOpenChange={setConfirmingUnmatched}
        side="bottom"
        contentClassName="max-w-md mx-auto rounded-t-xl"
        title={t('confirmDelete.unmatchedTitle')}
        description={t('confirmDelete.unmatchedBody', { count: unmatched.length })}
        cancelLabel={t('actions.cancel')}
        confirmLabel={t('actions.delete')}
        cancelTestId="orphans-delete-unmatched-cancel"
        confirmTestId="orphans-delete-unmatched-confirm"
        onConfirm={() => {
          setConfirmingUnmatched(false);
          void state.deleteAllUnmatched();
        }}
      />
    </Card>
  );
}
