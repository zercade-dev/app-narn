/**
 * ModelPicker — a popup table model selector shared by every model dropdown in
 * the app (the per-module model field, the Copilot picker, and the per-rule
 * model override in the batch routing editor).
 *
 * Replaces the old `<Select>` / combobox dropdowns: the trigger opens a dialog
 * containing a searchable, pricing-sortable table of discovered models. The
 * search box doubles as a free-text entry — anything typed can be committed as
 * a custom model id even when it isn't in the table, so providers that expose
 * no model list (or a model the user knows by name) stay fully usable.
 */
import * as React from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowDown,
  ArrowUp,
  ChevronsUpDown,
  Check,
  Info,
  Search,
  Loader2,
  AlertTriangle,
} from 'lucide-react';
import { getModelQuality } from '@zercade-dev/narn-shared';
import type {
  ModelInfo,
  ModelBilling,
  ModelQuality,
  ModelQualityLanguage,
} from '@zercade-dev/narn-shared';
import type { FootprintMap, FootprintEntry } from '@/hooks/use-model-footprints';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { buildModelLabel } from './CopilotModelSelector.js';

/** Columns the table can be sorted by: model name, measured quality, or cost. */
type SortKey = 'name' | 'quality' | 'input' | 'output' | 'cache';
type SortDir = 'asc' | 'desc';

/** A row offered before the model list — used for the "Default" choice in overrides. */
export interface ModelPickerSpecialOption {
  /** Value committed when the row is chosen. */
  value: string;
  /** Label rendered for the row. */
  label: string;
}

export interface ModelPickerProps {
  /** Field id; mirrored onto a hidden input so labels/forms/tests can read the value. */
  id: string;
  /** Currently selected model id (or a custom id, or a special-option value). */
  value: string;
  onValueChange: (value: string) => void;
  models: readonly ModelInfo[];
  disabled?: boolean;
  /** Trigger text when nothing is selected. */
  placeholder?: string;
  /**
   * Optional leading row (e.g. "Default") rendered above the model list and
   * always visible regardless of the search filter.
   */
  specialOption?: ModelPickerSpecialOption;
  /** Test id for the trigger button. */
  triggerTestId?: string;
  /** Extra classes for the trigger button (defaults to a column-shrinkable `w-full min-w-0 max-w-64`). */
  triggerClassName?: string;
  /**
   * Render the hidden `<input id>` value mirror (default true). Set false when
   * the caller owns its own always-present hidden input (e.g. so the value is
   * readable while models are still loading and the picker isn't mounted yet).
   */
  withHiddenInput?: boolean;
  /**
   * Measured VRAM footprints keyed by model id. When `onInspectFootprints` is
   * provided the picker shows a trailing "VRAM" column and an inspect button;
   * this map fills that column (local/Ollama modules only).
   */
  footprints?: FootprintMap;
  /** Starts a footprint sweep. Presence enables the VRAM column + inspect button. */
  onInspectFootprints?: () => void;
  /** Id of the model currently being probed, for a per-row spinner. */
  inspecting?: string | null;
  /** Sweep progress, for the inspect button's label/state. */
  inspectProgress?: { done: number; total: number } | null;
  /**
   * Marks this as a local-LLM (free) table: hides the Input/Output pricing
   * columns and orders rows by size/footprint instead of cost. When omitted,
   * inferred from whether models report a disk size.
   */
  local?: boolean;
  /** Provider identity used to look up bundled benchmark measurements. */
  providerId?: string;
  /** Project target languages; undefined means all benchmark languages. */
  targetLanguages?: readonly string[];
  /** Estimated prompt size before batching, independent of quality. */
  promptTokensEstimate?: number;
  /** Lowercased ids to mark as "Recommended" — badged and floated to the top. */
  recommendedModelIds?: ReadonlySet<string>;
  /** Disable custom entries for model fields constrained by an enum. */
  allowCustom?: boolean;
}

/** USD-per-million formatter, e.g. `$2.50`. Returns null for missing/non-finite input. */
function formatUsd(value: number | undefined): string | null {
  if (value === undefined || !Number.isFinite(value)) return null;
  return `$${value.toFixed(2)}`;
}

/** Relative multiplier formatter, e.g. `2×`. Returns null when absent. */
function formatMultiplier(value: number | undefined): string | null {
  if (value === undefined || !Number.isFinite(value)) return null;
  return `${value}×`;
}

/**
 * Compact token-count formatter for the context-window column, e.g.
 * `131072` → `128K`, `1048576` → `1M`. Falls back to the raw count for values
 * under 1K. Returns null for missing/non-finite input.
 */
function formatContextLength(value: number | undefined): string | null {
  if (value === undefined || !Number.isFinite(value) || value <= 0) return null;
  if (value >= 1_000_000) return `${+(value / 1_048_576).toFixed(1)}M`;
  if (value >= 1_000) return `${Math.round(value / 1024)}K`;
  return `${value}`;
}

/**
 * Disk-size formatter using base-1000 units (matching Ollama's own display),
 * e.g. `8540000000` → `8.5 GB`. Returns null for missing/non-finite input.
 */
function formatBytes(value: number | undefined): string | null {
  if (value === undefined || !Number.isFinite(value) || value <= 0) return null;
  if (value >= 1e9) return `${+(value / 1e9).toFixed(1)} GB`;
  if (value >= 1e6) return `${Math.round(value / 1e6)} MB`;
  if (value >= 1e3) return `${Math.round(value / 1e3)} KB`;
  return `${value} B`;
}

/** A byte count for sorting, treating "unknown" as largest so it sinks last. */
function bytesOrInfinity(value: number | undefined): number {
  return value === undefined ? Number.POSITIVE_INFINITY : value;
}

/**
 * Ordering for the local-model table. Before anything is measured (`!hasFootprint`)
 * the list is sorted by disk size ascending. Once footprints exist, models are
 * ranked by GPU placement (higher % first; un-measured models sink below
 * measured ones), VRAM size ascending breaks ties, then disk size, then name.
 */
function compareLocalModels(
  a: ModelInfo,
  b: ModelInfo,
  footprints: FootprintMap | undefined,
  hasFootprint: boolean,
): number {
  if (hasFootprint) {
    // gpuPercent → null when un-measured/errored; rank those last via -1.
    const ga = gpuPercent(footprints?.[a.id]) ?? -1;
    const gb = gpuPercent(footprints?.[b.id]) ?? -1;
    if (ga !== gb) return gb - ga;
    const va = bytesOrInfinity(footprints?.[a.id]?.sizeVramBytes);
    const vb = bytesOrInfinity(footprints?.[b.id]?.sizeVramBytes);
    if (va !== vb) return va - vb;
  }
  const da = bytesOrInfinity(a.sizeBytes);
  const db = bytesOrInfinity(b.sizeBytes);
  if (da !== db) return da - db;
  return (a.name ?? a.id).localeCompare(b.name ?? b.id);
}

/**
 * Renders the trailing VRAM-footprint cell: a spinner while this model is being
 * probed, an alert (with the error in a tooltip) on a failed probe, the
 * measured VRAM size when known, or an em dash when not yet inspected.
 */
function FootprintCell({
  entry,
  loading,
}: Readonly<{ entry: FootprintEntry | undefined; loading: boolean }>) {
  if (loading) return <Loader2 className="ml-auto h-3.5 w-3.5 animate-spin" aria-hidden="true" />;
  if (!entry) return <span className="text-muted-foreground">—</span>;
  if (entry.error) {
    return (
      <Tooltip>
        <TooltipTrigger
          render={<AlertTriangle className="ml-auto h-3.5 w-3.5 text-status-warn" />}
        />
        <TooltipContent className="max-w-xs">{entry.error}</TooltipContent>
      </Tooltip>
    );
  }
  const size = formatBytes(entry.sizeVramBytes ?? entry.sizeBytes);
  return size ? <>{size}</> : <span className="text-muted-foreground">—</span>;
}

/**
 * Fraction of a probed model that loaded into VRAM, as a 0–100 percentage
 * (`size_vram / size`). 100 means fully GPU-resident; less means part of the
 * model spilled to CPU (slow). Null when not measured or the probe failed.
 */
function gpuPercent(entry: FootprintEntry | undefined): number | null {
  if (!entry || entry.error) return null;
  const { sizeBytes, sizeVramBytes } = entry;
  if (sizeBytes === undefined || sizeVramBytes === undefined || sizeBytes <= 0) return null;
  return Math.round((sizeVramBytes / sizeBytes) * 100);
}

/**
 * Renders the trailing "Processor" cell reporting GPU placement: `100% GPU`
 * (fully resident) in muted text, or a partial figure (e.g. `55% GPU`) in amber
 * to flag CPU offload. A spinner while probing; an em dash when not measured.
 */
function ProcessorCell({
  entry,
  loading,
  label,
}: Readonly<{
  entry: FootprintEntry | undefined;
  loading: boolean;
  label: (pct: number) => string;
}>) {
  if (loading) return <Loader2 className="ml-auto h-3.5 w-3.5 animate-spin" aria-hidden="true" />;
  const pct = gpuPercent(entry);
  if (pct === null) return <span className="text-muted-foreground">—</span>;
  const text = label(pct);
  return pct >= 100 ? (
    <span className="text-muted-foreground">{text}</span>
  ) : (
    <span className="text-status-warn">{text}</span>
  );
}

/**
 * Sort cost for a column: prefers the absolute USD price, falling back to the
 * relative multiplier (Copilot SDK), then `Infinity` so unpriced models sort
 * last on an ascending sort. Within one picker all models share a provider, so
 * the units are consistent.
 */
function columnCost(billing: ModelBilling | undefined, key: SortKey): number {
  if (!billing) return Number.POSITIVE_INFINITY;
  if (key === 'input')
    return billing.inputCostPerMillion ?? billing.multiplier ?? Number.POSITIVE_INFINITY;
  if (key === 'output')
    return billing.outputCostPerMillion ?? billing.outputMultiplier ?? Number.POSITIVE_INFINITY;
  if (key === 'cache') return billing.cachedInputCostPerMillion ?? Number.POSITIVE_INFINITY;
  return Number.POSITIVE_INFINITY;
}

/**
 * Whether a model carries any usable pricing signal (absolute USD or a relative
 * multiplier, input or output). Models with none are hidden when the list has
 * priced models — but a fully unpriced list (e.g. local Ollama models, which
 * are free) stays fully visible.
 */
function hasPricing(billing: ModelBilling | undefined): boolean {
  if (!billing) return false;
  return (
    billing.inputCostPerMillion !== undefined ||
    billing.outputCostPerMillion !== undefined ||
    billing.multiplier !== undefined ||
    billing.outputMultiplier !== undefined
  );
}

/** Renders a price cell: absolute USD on top, multiplier below (whichever exist). */
function PriceCell({
  usd,
  multiplier,
}: Readonly<{ usd: number | undefined; multiplier?: number }>) {
  const price = formatUsd(usd);
  const mult = formatMultiplier(multiplier);
  if (!price && !mult) return <span className="text-muted-foreground">—</span>;
  return (
    <span className="flex flex-col leading-tight">
      {price && <span className="tabular-nums">{price}</span>}
      {mult && <span className="text-xs text-muted-foreground tabular-nums">{mult}</span>}
    </span>
  );
}

/**
 * Notable capability tags for a model: the string-array form some providers
 * report (e.g. Ollama's `/api/show`), minus the ubiquitous `completion` tag.
 * Defensive against other shapes — Copilot's `ModelInfo.capabilities` is an
 * object, not an array, so anything non-array yields no tags.
 */
function capabilityTags(capabilities: unknown): string[] {
  if (!Array.isArray(capabilities)) return [];
  return capabilities.filter((c): c is string => typeof c === 'string' && c !== 'completion');
}

/**
 * Renders a model's provider-reported capability tags as small badges, with
 * `thinking` emphasized so it's scannable at a glance. The ubiquitous
 * `completion` tag is dropped as noise; an em dash shows when nothing notable
 * remains.
 */
function CapabilitiesCell({ capabilities }: Readonly<{ capabilities: unknown }>) {
  const tags = capabilityTags(capabilities);
  if (tags.length === 0) return <span className="text-muted-foreground">—</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {tags.map((tag) => (
        <Badge key={tag} variant={tag === 'thinking' ? 'default' : 'outline'}>
          {tag}
        </Badge>
      ))}
    </span>
  );
}

/** Localize language names while keeping the code visible and usable as a fallback. */
function displayLanguage(language: string, names: Intl.DisplayNames | null): string {
  try {
    const name = names?.of(language);
    return name && name.toLowerCase() !== language.toLowerCase()
      ? `${name} (${language})`
      : language;
  } catch {
    return language;
  }
}

/** Keys a focused row handles itself; anything else is left to the browser. */
const ROW_NAV_KEYS = new Set(['ArrowDown', 'ArrowUp', 'Home', 'End']);

/** Keep tooltip interactions from selecting or navigating the containing row. */
function stopRowSelection(event: React.KeyboardEvent<HTMLElement>) {
  if (event.key === 'Enter' || event.key === ' ' || ROW_NAV_KEYS.has(event.key)) {
    event.stopPropagation();
  }
}

/**
 * Measured quality and its explanatory tooltip for one model row. An em dash
 * renders for unmeasured models or selections; missing scores are never guessed.
 */
function QualityCell({
  quality,
  allLanguages,
  targetLanguages,
  providerId,
  contextLength,
  promptTokensEstimate,
  languageNames,
  dateFormatter,
  descriptionId,
}: Readonly<{
  quality: ModelQuality;
  allLanguages: ModelQuality;
  targetLanguages?: readonly string[];
  providerId?: string;
  contextLength?: number;
  promptTokensEstimate?: number;
  languageNames: Intl.DisplayNames | null;
  dateFormatter: Intl.DateTimeFormat;
  descriptionId: string;
}>) {
  const { t, i18n } = useTranslation('config');
  const touchInteraction = React.useRef(false);
  const [qualityOpen, setQualityOpen] = React.useState(false);
  const [warningOpen, setWarningOpen] = React.useState(false);
  const qualityTooltipId = React.useId();
  const warningTooltipId = React.useId();
  const locale = i18n.resolvedLanguage ?? i18n.language ?? 'en';
  const languageLabel = (language: string) => displayLanguage(language, languageNames);
  // Match qualityFor's normalization while retaining the user's language order.
  const selectedLanguages =
    targetLanguages === undefined
      ? undefined
      : [...new Set(targetLanguages.map((language) => language.trim().toLowerCase()))];
  const missing = quality.languages.filter((entry) => entry.score === null);
  const breakdown = new Map<string, ModelQualityLanguage>();
  for (const entry of allLanguages.languages) {
    if (entry.score !== null) breakdown.set(entry.language, entry);
  }
  for (const entry of quality.languages) {
    if (
      !breakdown.has(entry.language) &&
      (entry.score !== null || targetLanguages !== undefined || quality.sourceProvider !== null)
    ) {
      breakdown.set(entry.language, entry);
    }
  }
  const orderedLanguages = [...breakdown.values()].sort((a, b) => {
    if (a.score === null && b.score !== null) return 1;
    if (a.score !== null && b.score === null) return -1;
    return (
      (a.score !== null && b.score !== null ? a.score - b.score : 0) ||
      a.language.localeCompare(b.language)
    );
  });
  const selectedSet = new Set(selectedLanguages);
  const averageLanguages =
    selectedLanguages === undefined
      ? quality.languages.filter((entry) => entry.score !== null)
      : quality.languages;
  const otherLanguages = allLanguages.languages.filter(
    (entry) => entry.score !== null && !selectedSet.has(entry.language),
  );
  const selectedProvider = providerId?.split(':')[0];
  const sourceProvider = quality.sourceProvider;
  const providerNames: Record<string, string> = {
    anthropic: 'Anthropic',
    openai: 'OpenAI',
    google: 'Google',
    deepseek: 'DeepSeek',
  };
  const qualityLabel =
    quality.score === null
      ? t(quality.premiumExcluded ? 'models.qualityPremium' : 'models.qualityNotMeasured')
      : t('models.qualityScore', { score: quality.score });
  const promptWarning =
    typeof promptTokensEstimate === 'number' &&
    Number.isFinite(promptTokensEstimate) &&
    promptTokensEstimate > 0 &&
    typeof contextLength === 'number' &&
    Number.isFinite(contextLength) &&
    contextLength > 0 &&
    promptTokensEstimate > contextLength;
  const warningLabel = promptWarning
    ? t('models.promptExceedsContext', {
        tokens: promptTokensEstimate.toLocaleString(locale),
        context: contextLength.toLocaleString(locale),
      })
    : '';
  const reportedDate = quality.reportedAt ? new Date(quality.reportedAt) : null;
  const measuredDate =
    reportedDate && Number.isFinite(reportedDate.getTime())
      ? dateFormatter.format(reportedDate)
      : null;
  // Keep the row description as readable text when the visual tooltip is closed.
  const qualityDetails = (
    <span className="flex flex-col gap-1">
      <span>{qualityLabel}</span>
      {quality.provisional && <span>{t('models.qualityProvisional')}</span>}
      <span>{t('models.qualityBenchmark')}</span>
      {selectedLanguages === undefined ? (
        <span>{t('models.qualityAverageAll')}</span>
      ) : selectedLanguages.length === 0 ? (
        <span>{t('models.qualityNoLanguages')}</span>
      ) : (
        <span>
          {t('models.qualityAverageLanguages', {
            languages: selectedLanguages.map(languageLabel).join(', '),
          })}
        </span>
      )}
      {missing.length > 0 && (quality.sourceProvider !== null || targetLanguages !== undefined) && (
        <span>
          {t('models.qualityMissingLanguage', {
            languages: missing.map((entry) => languageLabel(entry.language)).join(', '),
          })}
        </span>
      )}
      {orderedLanguages.map((entry) => (
        <span key={entry.language}>
          {languageLabel(entry.language)}: {entry.score ?? '—'}
          {entry.provisional && ` — ${t('models.qualityProvisional')}`}
        </span>
      ))}
      {measuredDate !== null && <span>{t('models.qualityMeasured', { date: measuredDate })}</span>}
      {quality.judgingVersion !== null && (
        <span>{t('models.qualityJudge', { version: quality.judgingVersion })}</span>
      )}
      {sourceProvider && sourceProvider !== selectedProvider && (
        <span>
          {t('models.qualityVia', {
            provider: providerNames[sourceProvider] ?? sourceProvider,
          })}
        </span>
      )}
    </span>
  );
  const languageRows = (entries: ModelQualityLanguage[], muted = false) => (
    <ul className={cn('flex flex-col gap-2', muted && 'text-background/70')}>
      {entries.map((entry) => (
        <li key={entry.language} className="flex flex-col gap-1">
          <span className="flex items-baseline justify-between gap-2">
            <span className="min-w-0 break-words">
              {languageLabel(entry.language)}
              {entry.provisional && (
                <span className="ml-1 text-[0.625rem] text-background/70">
                  {t('models.qualityCellProvisional')}
                </span>
              )}
            </span>
            <span className="shrink-0 tabular-nums">{entry.score ?? '—'}</span>
          </span>
          {entry.score !== null && (
            <span aria-hidden="true" className="h-1 overflow-hidden rounded-full bg-background/20">
              <span
                data-testid="model-quality-bar"
                className={cn('block h-full rounded-full bg-background', muted && 'opacity-60')}
                style={{ width: `${Math.min(100, Math.max(0, entry.score))}%` }}
              />
            </span>
          )}
        </li>
      ))}
    </ul>
  );
  const averageTitle = t(
    selectedLanguages === undefined ? 'models.qualityAllSection' : 'models.qualitySelectedSection',
  );
  const otherTitle = t('models.qualityOtherSection');
  const qualityCard = (
    <div className="flex w-full flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          {quality.score === null ? (
            <span className="text-sm font-semibold">{qualityLabel}</span>
          ) : (
            <span className="text-2xl leading-none font-semibold tabular-nums">
              {quality.score}
              <span className="text-xs font-normal text-background/70">/100</span>
            </span>
          )}
          <span className="text-background/70">{t('models.qualityDescription')}</span>
        </div>
        {quality.provisional && (
          <span className="rounded border border-background/30 px-1.5 py-0.5 text-[0.625rem] font-medium">
            {t('models.qualityProvisional')}
          </span>
        )}
      </div>
      <section
        aria-label={averageTitle}
        className="flex flex-col gap-2 border-t border-background/20 pt-3"
      >
        <h3 className="font-medium">
          {averageTitle}
          {selectedLanguages !== undefined &&
            selectedLanguages.length > 1 &&
            ` (${selectedLanguages.length})`}
        </h3>
        {selectedLanguages?.length === 0 ? (
          <span className="text-background/70">{t('models.qualityNoLanguages')}</span>
        ) : (
          languageRows(averageLanguages)
        )}
      </section>
      {selectedLanguages !== undefined &&
        selectedLanguages.length > 0 &&
        otherLanguages.length > 0 && (
          <section
            aria-label={otherTitle}
            className="flex flex-col gap-2 border-t border-background/20 pt-3 text-[0.6875rem]"
          >
            <h3 className="font-medium text-background/70">{otherTitle}</h3>
            {languageRows(otherLanguages, true)}
          </section>
        )}
      <div className="border-t border-background/20 pt-2 text-[0.625rem] text-background/70">
        <span>{t('models.qualityBenchmark')}</span>
        {measuredDate !== null && (
          <span> · {t('models.qualityMeasured', { date: measuredDate })}</span>
        )}
        {sourceProvider && sourceProvider !== selectedProvider && (
          <span>
            {' · '}
            {t('models.qualityVia', { provider: providerNames[sourceProvider] ?? sourceProvider })}
          </span>
        )}
      </div>
    </div>
  );

  return (
    <span className="inline-flex items-center gap-1.5">
      <span id={descriptionId} className="sr-only">
        {qualityDetails}
        {warningLabel && <span>{warningLabel}</span>}
      </span>
      <Tooltip
        open={qualityOpen}
        onOpenChange={(open, details) => {
          if (
            touchInteraction.current &&
            (details.reason === 'trigger-focus' || details.reason === 'trigger-press')
          )
            return;
          setQualityOpen(open);
        }}
      >
        <TooltipTrigger
          render={
            <button
              type="button"
              tabIndex={-1}
              className="rounded text-left tabular-nums underline decoration-dotted underline-offset-2 focus-visible:outline-2 focus-visible:outline-ring"
              aria-label={
                quality.provisional
                  ? `${qualityLabel} — ${t('models.qualityProvisional')}`
                  : qualityLabel
              }
              aria-describedby={qualityTooltipId}
              data-testid="model-quality-trigger"
              onPointerDown={(event) => {
                touchInteraction.current = event.pointerType === 'touch';
              }}
              onPointerEnter={(event) => {
                if (event.pointerType !== 'touch') touchInteraction.current = false;
              }}
              onPointerUp={(event) => {
                if (event.pointerType === 'touch') {
                  event.stopPropagation();
                  setWarningOpen(false);
                  setQualityOpen((open) => !open);
                }
              }}
              onClick={(event) => event.stopPropagation()}
              onKeyDown={stopRowSelection}
            />
          }
        >
          {quality.score ?? '—'}
          {quality.provisional && (
            <span className="ml-1 text-xs text-status-warn">{t('models.qualityProvisional')}</span>
          )}
        </TooltipTrigger>
        <TooltipContent
          id={qualityTooltipId}
          role="tooltip"
          className="max-h-[min(60vh,var(--available-height))] w-72 max-w-[calc(100vw_-_2rem)] flex-col items-start overflow-y-auto p-3"
          onClick={(event) => event.stopPropagation()}
          onKeyDown={stopRowSelection}
        >
          {qualityCard}
        </TooltipContent>
      </Tooltip>
      {promptWarning && (
        <Tooltip
          open={warningOpen}
          onOpenChange={(open, details) => {
            if (
              touchInteraction.current &&
              (details.reason === 'trigger-focus' || details.reason === 'trigger-press')
            )
              return;
            setWarningOpen(open);
          }}
        >
          <TooltipTrigger
            render={
              <button
                type="button"
                tabIndex={-1}
                className="inline-flex rounded text-status-warn focus-visible:outline-2 focus-visible:outline-ring"
                aria-label={warningLabel}
                aria-describedby={warningTooltipId}
                data-testid="model-prompt-warning"
                onPointerDown={(event) => {
                  touchInteraction.current = event.pointerType === 'touch';
                }}
                onPointerEnter={(event) => {
                  if (event.pointerType !== 'touch') touchInteraction.current = false;
                }}
                onPointerUp={(event) => {
                  if (event.pointerType === 'touch') {
                    event.stopPropagation();
                    setQualityOpen(false);
                    setWarningOpen((open) => !open);
                  }
                }}
                onClick={(event) => event.stopPropagation()}
                onKeyDown={stopRowSelection}
              />
            }
          >
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent
            id={warningTooltipId}
            role="tooltip"
            className="max-h-[min(60vh,var(--available-height))] max-w-xs overflow-y-auto"
            onClick={(event) => event.stopPropagation()}
            onKeyDown={stopRowSelection}
          >
            {warningLabel}
          </TooltipContent>
        </Tooltip>
      )}
    </span>
  );
}

interface SortableHeadProps {
  label: string;
  sortKey: SortKey;
  active: boolean;
  dir: SortDir;
  onSort: (key: SortKey) => void;
  className?: string;
}

function SortableHead({
  label,
  sortKey,
  active,
  dir,
  onSort,
  className,
}: Readonly<SortableHeadProps>) {
  return (
    <TableHead className={className}>
      <button
        type="button"
        className="-mx-1 flex items-center gap-1 rounded px-1 py-0.5 hover:text-foreground"
        onClick={() => onSort(sortKey)}
        aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}
      >
        {label}
        {active ? (
          dir === 'asc' ? (
            <ArrowUp className="h-3 w-3" />
          ) : (
            <ArrowDown className="h-3 w-3" />
          )
        ) : (
          <ChevronsUpDown className="h-3 w-3 opacity-40" />
        )}
      </button>
    </TableHead>
  );
}

/** Inset outline, which a `<tr>` paints reliably where a ring does not. */
const ROW_FOCUS_CLASS =
  'focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-[-2px]';

/**
 * Row a navigation key moves focus to, out of the body's selectable rows —
 * they are the ones carrying a tabindex, so the empty-state row is skipped.
 * Null at either end of the list: navigation does not wrap.
 */
function navTargetRow(key: string, row: HTMLTableRowElement): HTMLElement | null {
  const rows = Array.from(row.parentElement?.querySelectorAll<HTMLElement>('tr[tabindex]') ?? []);
  const index = rows.indexOf(row);
  if (index === -1) return null;
  if (key === 'Home') return rows[0] ?? null;
  if (key === 'End') return rows[rows.length - 1] ?? null;
  return rows[index + (key === 'ArrowDown' ? 1 : -1)] ?? null;
}

/** Preserve row identity across refreshed model records. */
function modelRowKey(model: ModelInfo): string {
  return `model:${model.id}`;
}

export function ModelPicker({
  id,
  value,
  onValueChange,
  models,
  disabled,
  placeholder,
  specialOption,
  triggerTestId,
  triggerClassName,
  withHiddenInput = true,
  footprints,
  onInspectFootprints,
  inspecting,
  inspectProgress,
  local,
  providerId,
  targetLanguages,
  promptTokensEstimate,
  recommendedModelIds,
  allowCustom = true,
}: Readonly<ModelPickerProps>): React.JSX.Element {
  const { t, i18n } = useTranslation('config');
  const descriptionPrefix = React.useId();
  const locale = i18n.resolvedLanguage ?? i18n.language ?? 'en';
  const languageNames = React.useMemo(() => {
    try {
      return new Intl.DisplayNames([locale], { type: 'language', fallback: 'none' });
    } catch {
      return null;
    }
  }, [locale]);
  const dateFormatter = React.useMemo(
    () => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }),
    [locale],
  );
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const [sort, setSort] = React.useState<{ key: SortKey; dir: SortDir }>({
    key: 'input',
    dir: 'asc',
  });
  const bodyRef = React.useRef<HTMLTableSectionElement>(null);
  // Discovery caches may contain partial records; an id-less model cannot be selected.
  const selectableModels = React.useMemo(
    () => models.filter((model) => typeof model?.id === 'string' && model.id.trim().length > 0),
    [models],
  );

  // Reset the search box whenever the dialog toggles so it never reopens stale.
  const handleOpenChange = React.useCallback((next: boolean) => {
    setOpen(next);
    setQuery('');
  }, []);

  const handleSort = React.useCallback((key: SortKey) => {
    setSort((prev) =>
      prev.key === key ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' },
    );
  }, []);

  const commit = React.useCallback(
    (next: string) => {
      onValueChange(next);
      setOpen(false);
    },
    [onValueChange],
  );

  // Rows are the grid's interactive unit, so they carry their own keys: Enter
  // or Space picks the row, the arrows and Home/End move between rows.
  const handleRowKeyDown = React.useCallback(
    (e: React.KeyboardEvent<HTMLTableRowElement>, rowId: string) => {
      // A held modifier means the keystroke is aimed at the browser (Ctrl+Home,
      // Cmd+ArrowDown), not at the row under focus.
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        commit(rowId);
        return;
      }
      if (!ROW_NAV_KEYS.has(e.key)) return;
      e.preventDefault();
      navTargetRow(e.key, e.currentTarget)?.focus();
    },
    [commit],
  );

  // ArrowDown hands the autofocused search box over to the list, so reaching a
  // row never means tabbing past the sort headers first.
  const handleSearchKeyDown = React.useCallback((e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'ArrowDown' || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    const anchor = bodyRef.current?.querySelector<HTMLElement>('tr[tabindex="0"]');
    if (!anchor) return;
    e.preventDefault();
    anchor.focus();
  }, []);

  const isRec = React.useCallback(
    (m: ModelInfo) => recommendedModelIds?.has(m.id.toLowerCase()) ?? false,
    [recommendedModelIds],
  );

  // Does the list have any priced model? When so, unpriced models are
  // de-emphasized (muted row) and sunk to the bottom rather than hidden. A
  // fully unpriced list (local Ollama models are free) keeps its normal order.
  const anyPriced = React.useMemo(
    () => selectableModels.some((m) => hasPricing(m.billing)),
    [selectableModels],
  );

  // Does any model expose cache pricing? The cache column is hidden otherwise.
  const showCacheColumn = React.useMemo(
    () => selectableModels.some((m) => m.billing?.cachedInputCostPerMillion !== undefined),
    [selectableModels],
  );

  // Does any model report notable capabilities (anything beyond the ubiquitous
  // `completion` tag)? The capabilities column is hidden otherwise — cloud
  // providers that report none never show an empty column.
  const showCapsColumn = React.useMemo(
    () => selectableModels.some((m) => capabilityTags(m.capabilityTags).length > 0),
    [selectableModels],
  );

  // Does any model report a native context window? The context column is
  // hidden otherwise — discovery only surfaces it for local models and for
  // cloud models the bundled pricing snapshot has a context length for.
  const showContextColumn = React.useMemo(
    () => selectableModels.some((m) => formatContextLength(m.contextLength) !== null),
    [selectableModels],
  );

  // Local-only size details, each its own muted trailing column. Shown only
  // when at least one model reports the field, so cloud providers never see them.
  const showParamsColumn = React.useMemo(
    () => selectableModels.some((m) => !!m.parameterSize),
    [selectableModels],
  );
  const showQuantColumn = React.useMemo(
    () => selectableModels.some((m) => !!m.quantizationLevel),
    [selectableModels],
  );
  const showDiskColumn = React.useMemo(
    () => selectableModels.some((m) => m.sizeBytes !== undefined),
    [selectableModels],
  );

  // Local-LLM (free) mode: explicit `local` prop wins; otherwise inferred from
  // whether models report a disk size. In local mode the cost columns carry no
  // signal, so Input/Output are hidden and ordering is driven by size/footprint.
  const localMode = local ?? showDiskColumn;

  // The VRAM footprint column + inspect button appear only when the caller
  // wires up inspection (local/Ollama modules).
  const showFootprintColumn = onInspectFootprints !== undefined;

  // Whether any model has a measured VRAM footprint — switches the local sort
  // from "disk size asc" to "GPU placement desc, then VRAM asc".
  const hasFootprintData = React.useMemo(
    () => selectableModels.some((m) => footprints?.[m.id]?.sizeVramBytes !== undefined),
    [selectableModels, footprints],
  );

  // Keep the selected average and full benchmark breakdown together per model.
  // An absent provider is passed as empty, which never matches a provider record.
  const qualityByModelId = React.useMemo(() => {
    const map = new Map<string, { selected: ModelQuality; all: ModelQuality }>();
    for (const m of selectableModels) {
      const selected = getModelQuality(providerId ?? '', m.id, targetLanguages);
      const all =
        targetLanguages === undefined ? selected : getModelQuality(providerId ?? '', m.id);
      map.set(m.id, { selected, all });
    }
    return map;
  }, [selectableModels, providerId, targetLanguages]);

  const trimmedQuery = query.trim();
  const filtered = React.useMemo(() => {
    const needle = trimmedQuery.toLowerCase();
    const matched = needle
      ? selectableModels.filter((m) => `${m.name ?? ''} ${m.id}`.toLowerCase().includes(needle))
      : selectableModels.slice();
    matched.sort((a, b) => {
      // Quality takes precedence over recommendation, pricing and local layout.
      if (sort.key === 'quality') {
        const sa = qualityByModelId.get(a.id)?.selected.score ?? null;
        const sb = qualityByModelId.get(b.id)?.selected.score ?? null;
        if (sa === null && sb !== null) return 1;
        if (sa !== null && sb === null) return -1;
        const cmp = sa !== null && sb !== null ? sa - sb : 0;
        return (
          (sort.dir === 'asc' ? cmp : -cmp) ||
          (a.name ?? a.id ?? '').localeCompare(b.name ?? b.id ?? '')
        );
      }
      if (localMode) {
        // Local models carry no pricing, so order by footprint instead: once
        // anything is measured, best GPU placement first (VRAM asc on ties);
        // before measuring, smallest disk size first.
        return compareLocalModels(a, b, footprints, hasFootprintData);
      }
      // Recommended models float to the top for the other sorts.
      const ar = isRec(a) ? 0 : 1;
      const br = isRec(b) ? 0 : 1;
      if (ar !== br) return ar - br;
      // Unpriced models sink to the bottom when the list has priced ones,
      // for the other columns and both directions.
      if (anyPriced) {
        const aUnpriced = hasPricing(a.billing) ? 0 : 1;
        const bUnpriced = hasPricing(b.billing) ? 0 : 1;
        if (aUnpriced !== bUnpriced) return aUnpriced - bUnpriced;
      }
      let cmp: number;
      if (sort.key === 'name') {
        cmp = (a.name ?? a.id).localeCompare(b.name ?? b.id);
      } else {
        cmp = columnCost(a.billing, sort.key) - columnCost(b.billing, sort.key);
      }
      return sort.dir === 'asc' ? cmp : -cmp;
    });
    return matched;
  }, [
    selectableModels,
    trimmedQuery,
    sort,
    anyPriced,
    localMode,
    footprints,
    hasFootprintData,
    qualityByModelId,
    isRec,
  ]);

  // A custom-entry action is offered whenever the typed text isn't an exact id match.
  const exactMatch = selectableModels.some((m) => m.id === trimmedQuery);
  const canUseCustom = allowCustom && trimmedQuery !== '' && !exactMatch;

  // Ids of the selectable rows, in render order. Exactly one of them sits in
  // the tab order — the selected row when it survives the filter, else the
  // first — so reaching the list never means tabbing through a
  // several-hundred-model provider catalogue; the arrows take it from there.
  const rowIds = React.useMemo(() => {
    const ids = filtered.map((m) => m.id);
    if (specialOption && trimmedQuery === '') ids.unshift(specialOption.value);
    return ids;
  }, [filtered, specialOption, trimmedQuery]);
  const anchorRowId = rowIds.includes(value) ? value : rowIds[0];

  // Trigger label: the discovered model's label, else the raw value (custom id),
  // else the special option's label, else the placeholder.
  const selectedModel = selectableModels.find((m) => m.id === value);
  let triggerLabel: string;
  if (selectedModel) {
    triggerLabel = buildModelLabel(selectedModel);
  } else if (specialOption && value === specialOption.value) {
    triggerLabel = specialOption.label;
  } else if (value !== '') {
    triggerLabel = value;
  } else {
    triggerLabel = placeholder ?? t('models.select');
  }

  const colSpan =
    1 + // Model column
    1 + // Quality column
    (localMode ? 0 : 2) + // Input + Output (hidden for local models)
    (showCacheColumn ? 1 : 0) +
    (showCapsColumn ? 1 : 0) +
    (showContextColumn ? 1 : 0) +
    (showParamsColumn ? 1 : 0) +
    (showQuantColumn ? 1 : 0) +
    (showDiskColumn ? 1 : 0) +
    (showFootprintColumn ? 2 : 0);

  return (
    <>
      {/* Hidden input preserves the field id so external selectors/forms can read the value. */}
      {withHiddenInput && <input type="hidden" id={id} value={value} readOnly />}
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogTrigger
          render={
            <Button
              type="button"
              variant="outline"
              disabled={disabled}
              data-testid={triggerTestId}
              className={cn(
                'w-full min-w-0 max-w-64 justify-between font-normal',
                triggerClassName,
              )}
            >
              <span className="truncate">{triggerLabel}</span>
              <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
            </Button>
          }
        />
        <DialogContent className="max-w-4xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-1.5">
              {t('models.pickTitle')}
              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      aria-label={t('models.pricingInfoAria')}
                      className="inline-flex text-muted-foreground hover:text-foreground"
                    />
                  }
                >
                  <Info className="h-3.5 w-3.5" />
                </TooltipTrigger>
                <TooltipContent className="max-w-xs">{t('models.pricingNote')}</TooltipContent>
              </Tooltip>
            </DialogTitle>
          </DialogHeader>

          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleSearchKeyDown}
              placeholder={t('models.searchOrType')}
              className="h-9 pl-8"
              data-testid="model-picker-search"
            />
          </div>

          {showFootprintColumn && (
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span aria-live="polite">
                {inspectProgress
                  ? t('models.footprintInspecting', {
                      done: inspectProgress.done,
                      total: inspectProgress.total,
                      model: inspecting ?? '',
                    })
                  : t('models.footprintHint')}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={disabled || inspectProgress !== null}
                onClick={onInspectFootprints}
                data-testid="model-picker-inspect-footprint"
              >
                {inspectProgress && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {inspectProgress
                  ? t('models.footprintInspectingShort')
                  : t('models.inspectFootprint')}
              </Button>
            </div>
          )}

          <p className="text-xs text-muted-foreground">{t('models.qualityDescription')}</p>
          <div className="max-h-[70vh] overflow-y-auto rounded-md border">
            <Table role="grid" aria-label={t('models.pickTitle')}>
              <TableHeader className="sticky top-0 z-10 bg-popover">
                <TableRow>
                  <SortableHead
                    label={t('models.colModel')}
                    sortKey="name"
                    active={sort.key === 'name'}
                    dir={sort.dir}
                    onSort={handleSort}
                  />
                  <SortableHead
                    label={t('models.colQuality')}
                    sortKey="quality"
                    active={sort.key === 'quality'}
                    dir={sort.dir}
                    onSort={handleSort}
                  />
                  {showCapsColumn && <TableHead>{t('models.colCapabilities')}</TableHead>}
                  {showContextColumn && (
                    <TableHead className="text-right">{t('models.colContext')}</TableHead>
                  )}
                  {/* Local models carry no pricing — Input/Output are hidden
                      there entirely; cloud providers keep the cost columns. */}
                  {!localMode && (
                    <SortableHead
                      label={t('models.colInput')}
                      sortKey="input"
                      active={sort.key === 'input'}
                      dir={sort.dir}
                      onSort={handleSort}
                      className="text-right"
                    />
                  )}
                  {!localMode && (
                    <SortableHead
                      label={t('models.colOutput')}
                      sortKey="output"
                      active={sort.key === 'output'}
                      dir={sort.dir}
                      onSort={handleSort}
                      className="text-right"
                    />
                  )}
                  {showCacheColumn && (
                    <SortableHead
                      label={t('models.colCache')}
                      sortKey="cache"
                      active={sort.key === 'cache'}
                      dir={sort.dir}
                      onSort={handleSort}
                      className="text-right"
                    />
                  )}
                  {showParamsColumn && (
                    <TableHead className="text-right font-normal text-muted-foreground">
                      {t('models.colParameters')}
                    </TableHead>
                  )}
                  {showQuantColumn && (
                    <TableHead className="text-right font-normal text-muted-foreground">
                      {t('models.colQuantization')}
                    </TableHead>
                  )}
                  {showDiskColumn && (
                    <TableHead className="text-right font-normal text-muted-foreground">
                      {t('models.colSize')}
                    </TableHead>
                  )}
                  {showFootprintColumn && (
                    <TableHead className="text-right font-normal text-muted-foreground">
                      {t('models.colVram')}
                    </TableHead>
                  )}
                  {showFootprintColumn && (
                    <TableHead className="text-right font-normal text-muted-foreground">
                      {t('models.colProcessor')}
                    </TableHead>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody ref={bodyRef}>
                {specialOption && trimmedQuery === '' && (
                  <TableRow
                    className={cn('cursor-pointer', ROW_FOCUS_CLASS)}
                    aria-selected={value === specialOption.value}
                    tabIndex={specialOption.value === anchorRowId ? 0 : -1}
                    data-state={value === specialOption.value ? 'selected' : undefined}
                    onClick={() => commit(specialOption.value)}
                    onKeyDown={(e) => handleRowKeyDown(e, specialOption.value)}
                  >
                    <TableCell className="font-medium">
                      <span className="flex items-center gap-1.5">
                        {value === specialOption.value && <Check className="h-3.5 w-3.5" />}
                        {specialOption.label}
                      </span>
                    </TableCell>
                    <TableCell className="text-muted-foreground">—</TableCell>
                    {showCapsColumn && <TableCell className="text-muted-foreground">—</TableCell>}
                    {showContextColumn && (
                      <TableCell className="text-right text-muted-foreground">—</TableCell>
                    )}
                    {!localMode && (
                      <TableCell className="text-right text-muted-foreground">—</TableCell>
                    )}
                    {!localMode && (
                      <TableCell className="text-right text-muted-foreground">—</TableCell>
                    )}
                    {showCacheColumn && (
                      <TableCell className="text-right text-muted-foreground">—</TableCell>
                    )}
                    {showParamsColumn && (
                      <TableCell className="text-right text-muted-foreground">—</TableCell>
                    )}
                    {showQuantColumn && (
                      <TableCell className="text-right text-muted-foreground">—</TableCell>
                    )}
                    {showDiskColumn && (
                      <TableCell className="text-right text-muted-foreground">—</TableCell>
                    )}
                    {showFootprintColumn && (
                      <TableCell className="text-right text-muted-foreground">—</TableCell>
                    )}
                    {showFootprintColumn && (
                      <TableCell className="text-right text-muted-foreground">—</TableCell>
                    )}
                  </TableRow>
                )}
                {filtered.map((m, index) => (
                  <TableRow
                    key={modelRowKey(m)}
                    className={cn(
                      'cursor-pointer',
                      ROW_FOCUS_CLASS,
                      // De-emphasize models with no pricing (sunk to the bottom).
                      anyPriced && !hasPricing(m.billing) && 'opacity-60',
                    )}
                    aria-selected={m.id === value}
                    aria-describedby={`${descriptionPrefix}-${index}`}
                    tabIndex={m.id === anchorRowId ? 0 : -1}
                    data-state={m.id === value ? 'selected' : undefined}
                    data-testid="model-picker-row"
                    onClick={() => commit(m.id)}
                    onKeyDown={(event) => handleRowKeyDown(event, m.id)}
                  >
                    <TableCell>
                      <span className="flex items-center gap-1.5">
                        {m.id === value && <Check className="h-3.5 w-3.5 shrink-0" />}
                        <span className="flex min-w-0 flex-col leading-tight">
                          <span className="truncate font-medium">{m.name ?? m.id}</span>
                          {m.name && (
                            <span className="truncate font-mono text-xs text-muted-foreground">
                              {m.id}
                            </span>
                          )}
                        </span>
                        {isRec(m) && (
                          <Badge variant="default" data-testid="model-recommended-badge">
                            {t('models.recommendedBadge')}
                          </Badge>
                        )}
                      </span>
                    </TableCell>
                    <TableCell>
                      <QualityCell
                        quality={qualityByModelId.get(m.id)!.selected}
                        allLanguages={qualityByModelId.get(m.id)!.all}
                        providerId={providerId}
                        targetLanguages={targetLanguages}
                        contextLength={m.contextLength}
                        promptTokensEstimate={promptTokensEstimate}
                        languageNames={languageNames}
                        dateFormatter={dateFormatter}
                        descriptionId={`${descriptionPrefix}-${index}`}
                      />
                    </TableCell>
                    {showCapsColumn && (
                      <TableCell>
                        <CapabilitiesCell capabilities={m.capabilityTags} />
                      </TableCell>
                    )}
                    {showContextColumn && (
                      <TableCell className="text-right tabular-nums">
                        {formatContextLength(m.contextLength) ?? (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                    )}
                    {!localMode && (
                      <TableCell className="text-right">
                        <PriceCell
                          usd={m.billing?.inputCostPerMillion}
                          multiplier={m.billing?.multiplier}
                        />
                      </TableCell>
                    )}
                    {!localMode && (
                      <TableCell className="text-right">
                        <PriceCell
                          usd={m.billing?.outputCostPerMillion}
                          multiplier={m.billing?.outputMultiplier}
                        />
                      </TableCell>
                    )}
                    {showCacheColumn && (
                      <TableCell className="text-right">
                        <PriceCell usd={m.billing?.cachedInputCostPerMillion} />
                      </TableCell>
                    )}
                    {showParamsColumn && (
                      <TableCell className="text-right text-xs whitespace-nowrap text-muted-foreground">
                        {m.parameterSize ?? '—'}
                      </TableCell>
                    )}
                    {showQuantColumn && (
                      <TableCell className="text-right text-xs whitespace-nowrap text-muted-foreground">
                        {m.quantizationLevel ?? '—'}
                      </TableCell>
                    )}
                    {showDiskColumn && (
                      <TableCell className="text-right text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                        {formatBytes(m.sizeBytes) ?? '—'}
                      </TableCell>
                    )}
                    {showFootprintColumn && (
                      <TableCell className="text-right text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                        <FootprintCell entry={footprints?.[m.id]} loading={inspecting === m.id} />
                      </TableCell>
                    )}
                    {showFootprintColumn && (
                      <TableCell className="text-right text-xs whitespace-nowrap tabular-nums">
                        <ProcessorCell
                          entry={footprints?.[m.id]}
                          loading={inspecting === m.id}
                          label={(pct) => t('models.gpuPlacement', { pct })}
                        />
                      </TableCell>
                    )}
                  </TableRow>
                ))}
                {filtered.length === 0 && !canUseCustom && (
                  <TableRow>
                    <TableCell
                      colSpan={colSpan}
                      className="py-6 text-center text-muted-foreground"
                      data-testid="model-picker-empty"
                    >
                      {selectableModels.length === 0 ? t('models.noModels') : t('models.noMatches')}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>

          {canUseCustom && (
            <Button
              type="button"
              variant="outline"
              className="w-full justify-start font-normal"
              data-testid="model-picker-use-custom"
              onClick={() => commit(trimmedQuery)}
            >
              <Check className="h-4 w-4 shrink-0" />
              <span className="truncate">{t('models.useCustom', { model: trimmedQuery })}</span>
            </Button>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
