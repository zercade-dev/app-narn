import { useEffect, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import {
  LANGUAGE_REGISTRY,
  PSEUDO_LANGUAGE_CODE,
  buildKnownHeadersSet,
  parseGameCSV,
  buildCsvColumnMap,
  findRawNewlineLanguages,
  detectCsvCollection,
  csvHasKeyAndSourceColumns,
  entryCollection,
  type CsvCollection,
  type OrphanReviewCounts,
  type OrphanReviewResponse,
  type Project,
} from '@zercade-dev/narn-shared';
import { useProjectStore } from '../../stores/project-store.js';
import { useStringStore } from '../../stores/string-store.js';
import { apiRequest, apiDownload } from '../../hooks/use-api.js';
import { useGuideStore } from '../../stores/guide-store.js';
import { useViewStore } from '../../stores/view-store.js';
import { ORPHANS_CHANGED_EVENT } from '../../lib/orphan-events.js';
import { useAsyncAction } from '../../hooks/use-async-action.js';
import { PseudoTestHelp } from './PseudoTestHelp.js';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { LangCodeChip } from '@/components/ui/lang-code-chip';
import { useCloseOnGuideBack } from '../../lib/tour/close-form.js';

interface DiffSummary {
  imported: number;
  diff: { new: number; changed: number; removed: number };
  skippedRows?: number;
  /** Rows dropped because they mis-split on the CSV dialect's quote ambiguity. */
  malformedRows?: number;
  ghostsBlocked?: number;
  glossariesSkipped?: number;
  /** Languages auto-activated because their column carried translations. */
  activatedLanguages?: string[];
  /** Language column headers that appeared more than once and were merged. */
  duplicateLanguageHeaders?: string[];
  /** Languages with a cell containing a raw newline byte instead of the literal \n marker. */
  rawNewlineLanguages?: string[];
  /** Main: guard apostrophes removed. Client: apostrophe + trigger cells kept as written. */
  formulaGuardCells?: number;
  /** Automatic pre-import safety snapshot taken by the server before the import. */
  snapshot?: { filename: string; createdAt: string };
  /** Entries the import turned into orphans, in either mode. */
  orphans?: number;
  /** Mode the import ran under. */
  mode?: 'add-only' | 'full-replace';
}

type ImportMode = 'add-only' | 'full-replace';

/** The target languages a person has switched on or off and not saved yet. */
type LanguageTicks = Readonly<Record<string, boolean>>;
const NO_TICKS: LanguageTicks = {};

const withTicks = (saved: readonly string[], ticks: LanguageTicks): string[] => [
  ...saved.filter((code) => ticks[code] !== false),
  ...Object.keys(ticks).filter((code) => ticks[code] && !saved.includes(code)),
];

type ExportTarget = 'editor' | 'spreadsheet';

/** How the import's orphans pair up, while it is worked out, or nothing to show. */
type OrphanBreakdown = 'loading' | OrphanReviewCounts | null;

/** A dry run's counts for one import mode, or its in-flight marker. */
type ImportPreview = 'loading' | { orphans: number; changed: number; formulaGuardCells: number };

/**
 * Data tab — how strings get in and out of the project: source/target
 * language selection, CSV import (with an unknown-headers confirmation gate),
 * and CSV export (including the template download). Everything else that
 * used to live alongside this on the old combined Config tab (rename, TM
 * policy, batch grouping, module settings, LQA checks, danger zone) stayed on
 * `ConfigTab.tsx`.
 */
export function DataTab() {
  const { t } = useTranslation('config');
  const { t: tCommon } = useTranslation('common');
  const { projects, activeProjectId, fetchProjects, updateLanguages } = useProjectStore();
  // Entries the string table already loaded; used to decide whether the
  // project has any live client strings worth offering an export choice for.
  const loadedEntries = useStringStore((s) => s.entries);
  const loadedEntriesProjectId = useStringStore((s) => s.loadedProjectId);
  const fetchEntries = useStringStore((s) => s.fetchEntries);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Always reflects the current activeProjectId; used to guard async import callbacks.
  const activeProjectIdRef = useRef(activeProjectId);
  // Identity of the file the in-flight orphan preview was fetched for; used to
  // discard a stale resolution when the user swaps files before it resolves.
  const previewFileRef = useRef<File | null>(null);
  useEffect(() => {
    activeProjectIdRef.current = activeProjectId;
    // A project switch invalidates any in-flight preview fetch for the old
    // project — clear the guard so a late resolution is ignored like the
    // explicit-close path (closeImportWarn) does.
    previewFileRef.current = null;
  }, [activeProjectId]);
  const [diffNotice, setDiffNotice] = useState<DiffSummary | null>(null);
  const [orphanBreakdown, setOrphanBreakdown] = useState<OrphanBreakdown>(null);
  // Only the latest import's breakdown request may fill the notice.
  const breakdownRequestRef = useRef(0);
  const [importing, setImporting] = useState(false);
  const [pendingImportFile, setPendingImportFile] = useState<File | null>(null);
  const [unknownHeaders, setUnknownHeaders] = useState<string[]>([]);
  const [rawNewlineLanguages, setRawNewlineLanguages] = useState<string[]>([]);
  const [importWarnOpen, setImportWarnOpen] = useState(false);
  const [importMode, setImportMode] = useState<ImportMode>('full-replace');
  // Dry-run results per mode: the two modes orphan different rows in a client file.
  const [importPreviews, setImportPreviews] = useState<Partial<Record<ImportMode, ImportPreview>>>(
    {},
  );
  const [languageTicks, setLanguageTicks] = useState(NO_TICKS);
  const [includeContext, setIncludeContext] = useState(false);
  const [discardUntranslatable, setDiscardUntranslatable] = useState(false);
  // Never persisted: a spreadsheet file can't be mistaken for an editor file on
  // a later export, so this falls back to the editor at every reset point.
  const [exportTarget, setExportTarget] = useState<ExportTarget>('editor');
  const [exportTargetProjectId, setExportTargetProjectId] = useState(activeProjectId);
  if (exportTargetProjectId !== activeProjectId) {
    setExportTargetProjectId(activeProjectId);
    setExportTarget('editor');
  }
  const [exportLanguages, setExportLanguages] = useState<string[] | null>(null);
  const [pseudoAs, setPseudoAs] = useState<string>('none');
  const [pendingCollection, setPendingCollection] = useState<CsvCollection>('main');
  // Null until the user picks one; the default then follows what the project holds.
  const [exportCollection, setExportCollection] = useState<CsvCollection | null>(null);

  const activeProject = projects.find((p) => p.id === activeProjectId);

  useEffect(() => {
    fetchProjects();
  }, [fetchProjects]);

  // The strings table normally loads entries; the Data tab needs them too to
  // know whether the project has client strings. Skip when already loaded. A
  // failed fetch just leaves the export collection control hidden.
  useEffect(() => {
    if (!activeProjectId) return;
    if (useStringStore.getState().loadedProjectId === activeProjectId) return;
    void Promise.resolve(fetchEntries(activeProjectId)).catch(() => {});
  }, [activeProjectId, fetchEntries]);

  // Reset pending state during render when the active project changes
  const [prevActiveProjectId, setPrevActiveProjectId] = useState(activeProjectId);
  if (prevActiveProjectId !== activeProjectId) {
    setPrevActiveProjectId(activeProjectId);
    setLanguageTicks(NO_TICKS);
    setExportLanguages(null);
    setExportCollection(null);
    setPendingCollection('main');
    setDiffNotice(null);
    setOrphanBreakdown(null);
    setPendingImportFile(null);
    setUnknownHeaders([]);
    setRawNewlineLanguages([]);
    setImportWarnOpen(false);
    setImportMode('full-replace');
    setImportPreviews({});
    setImporting(false);
  }

  const availableTargetLanguages = LANGUAGE_REGISTRY.filter(
    (l) => l.code !== activeProject?.sourceLanguage,
  );
  // Languages offered as directly-selectable export columns. Pseudo is excluded
  // here: it can only be exported by substituting its text into a real language
  // column via the `pseudoAs` control below, never as its own column.
  const exportableLanguages = (activeProject?.activeLanguages ?? []).filter(
    (code) => code !== PSEUDO_LANGUAGE_CODE,
  );
  const liveEntries =
    loadedEntriesProjectId === activeProjectId ? loadedEntries.filter((e) => !e.orphanedAt) : [];
  const hasClientStrings = liveEntries.some((e) => entryCollection(e) === 'client');
  const hasMainStrings = liveEntries.some((e) => entryCollection(e) === 'main');
  // A stale 'client' choice must not outlive the last client string.
  const effectiveExportCollection: CsvCollection = !hasClientStrings
    ? 'main'
    : (exportCollection ?? (hasMainStrings ? 'main' : 'client'));
  const savedLanguages = activeProject?.activeLanguages ?? [];
  const currentLanguages = withTicks(savedLanguages, languageTicks);
  const isDirty = Object.entries(languageTicks).some(
    ([code, checked]) => savedLanguages.includes(code) !== checked,
  );
  // "Select all" means every real language: Pseudo-test is a QA tool, ticked
  // only on purpose (and kept when it was).
  const selectableTargetCodes = availableTargetLanguages
    .map((l) => l.code)
    .filter((code) => code !== PSEUDO_LANGUAGE_CODE);
  const allChecked =
    selectableTargetCodes.length > 0 &&
    selectableTargetCodes.every((code) => currentLanguages.includes(code));

  // Ticking a language and unticking it again leaves nothing to save.
  const tickLanguages = (codes: readonly string[], checked: boolean) => {
    setLanguageTicks((ticks) => {
      const next = { ...ticks };
      for (const code of codes) {
        if (savedLanguages.includes(code) === checked) delete next[code];
        else next[code] = checked;
      }
      return next;
    });
  };

  const handleToggleAll = () => {
    if (allChecked) tickLanguages(currentLanguages, false);
    else tickLanguages(selectableTargetCodes, true);
  };

  /**
   * The languages to save. The server takes the complete list, and another tab
   * or somebody else may have changed it since this page was loaded.
   */
  const loadTickedLanguages = async (projectId: string, sourceLanguage?: string) => {
    const project = await apiRequest<Project>(`/projects/${projectId}`);
    const source = sourceLanguage ?? project.sourceLanguage;
    return withTicks(project.activeLanguages, languageTicks).filter((code) => code !== source);
  };

  /** What was ticked while the save was on its way is still to be saved. */
  const dropSavedTicks = () =>
    setLanguageTicks((ticks) => (ticks === languageTicks ? NO_TICKS : ticks));

  const selectedExportLanguages = exportLanguages ?? exportableLanguages;
  const allExportChecked =
    exportableLanguages.length > 0 &&
    exportableLanguages.every((code) => selectedExportLanguages.includes(code));

  const handleExportToggleAll = () => {
    if (allExportChecked) {
      setExportLanguages([]);
    } else {
      setExportLanguages(exportableLanguages);
    }
  };

  const { run: handleSaveLanguages, busy: savingLanguages } = useAsyncAction(
    async () => {
      if (!activeProject) return;
      await updateLanguages(activeProject.id, await loadTickedLanguages(activeProject.id));
      await fetchProjects();
      dropSavedTicks();
    },
    {
      errorFallback: '',
      onError: (err) => {
        toast.error(t('languagesUpdateFailed', { message: (err as Error).message }));
        return true;
      },
    },
  );

  const handleSourceLanguageChange = async (code: string) => {
    if (!activeProject) return;
    // A source change also commits any staged target-language edit: a draft left
    // pending would survive into a later Save and write the new source language
    // back into activeLanguages.
    try {
      const languages = await loadTickedLanguages(activeProject.id, code);
      await updateLanguages(activeProject.id, languages, code);
      await fetchProjects();
      dropSavedTicks();
    } catch (err) {
      toast.error(t('sourceLanguageUpdateFailed', { message: (err as Error).message }));
    }
  };

  // Fills the notice's breakdown line; a failure just leaves the line out.
  const loadOrphanBreakdown = async (projectId: string) => {
    const request = ++breakdownRequestRef.current;
    const isCurrent = () =>
      request === breakdownRequestRef.current && activeProjectIdRef.current === projectId;
    setOrphanBreakdown('loading');
    try {
      const review = await apiRequest<OrphanReviewResponse>(
        `/projects/${projectId}/orphans/review?summary=1`,
      );
      if (isCurrent()) setOrphanBreakdown(review?.counts ?? null);
    } catch {
      if (isCurrent()) setOrphanBreakdown(null);
    }
  };

  const doImport = async (file: File, mode: ImportMode) => {
    if (!activeProject) return;
    const importProjectId = activeProject.id;
    setImporting(true);
    setDiffNotice(null);
    breakdownRequestRef.current += 1;
    setOrphanBreakdown(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('mode', mode);
      const result = await apiRequest<DiffSummary>(`/projects/${importProjectId}/import`, {
        method: 'POST',
        body: formData,
      });
      if (activeProjectIdRef.current === importProjectId) {
        setDiffNotice(result);
        if ((result.orphans ?? 0) > 0) void loadOrphanBreakdown(importProjectId);
        // Imported rows may have added or removed client strings.
        void Promise.resolve(fetchEntries(importProjectId)).catch(() => {});
      }
      // Whatever shows or counts this project's orphans rechecks them.
      globalThis.dispatchEvent(new CustomEvent(ORPHANS_CHANGED_EVENT, { detail: importProjectId }));
      // The server may have auto-activated languages found in the file;
      // refresh so the language checkboxes reflect the new active set.
      if (result.activatedLanguages && result.activatedLanguages.length > 0) {
        await fetchProjects();
      }
    } catch (err) {
      if (activeProjectIdRef.current === importProjectId) {
        toast.error(t('importFailed', { message: (err as Error).message }));
      }
    } finally {
      if (activeProjectIdRef.current === importProjectId) {
        setImporting(false);
      }
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // Fetches a dry run so the sheet can say what the import would do in this
  // mode. Takes the file explicitly: on sheet open the state setter hasn't
  // committed yet.
  const fetchImportPreview = async (file: File, mode: ImportMode) => {
    if (!activeProject) return;
    const importProjectId = activeProject.id;
    previewFileRef.current = file;
    setImportPreviews((prev) => ({ ...prev, [mode]: 'loading' }));
    const isCurrent = () =>
      previewFileRef.current === file && activeProjectIdRef.current === importProjectId;
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('dryRun', 'true');
      formData.append('mode', mode);
      const preview = await apiRequest<DiffSummary>(`/projects/${importProjectId}/import`, {
        method: 'POST',
        body: formData,
      });
      if (isCurrent()) {
        setImportPreviews((prev) => ({
          ...prev,
          [mode]: {
            orphans: preview.orphans ?? 0,
            changed: preview.diff?.changed ?? 0,
            formulaGuardCells: preview.formulaGuardCells ?? 0,
          },
        }));
      }
    } catch {
      // preview is best-effort; import still allowed
      if (isCurrent()) {
        setImportPreviews((prev) => {
          const next = { ...prev };
          delete next[mode];
          return next;
        });
      }
    }
  };

  const selectImportMode = (mode: ImportMode) => {
    setImportMode(mode);
    if (!pendingImportFile) return;
    // A main add-only import orphans nothing, so there is nothing to preview.
    if (mode === 'add-only' && pendingCollection === 'main') return;
    if (importPreviews[mode]) return; // already fetched or in flight
    void fetchImportPreview(pendingImportFile, mode);
  };

  // Clears the import-review warning sheet, dropping the pending file. Used by
  // the explicit Cancel button and the overlay/Escape close path so a dismissed
  // sheet never leaves a stale `pendingImportFile` lingering in state.
  const closeImportWarn = () => {
    setImportWarnOpen(false);
    setPendingImportFile(null);
    setUnknownHeaders([]);
    setRawNewlineLanguages([]);
    setPendingCollection('main');
    setImportMode('full-replace');
    setImportPreviews({});
    previewFileRef.current = null;
  };
  // The guide's Back from its "confirm the import" step: the same as Cancel.
  useCloseOnGuideBack(importWarnOpen, 'confirm-import', closeImportWarn);

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeProject) return;

    try {
      const text = await file.text();
      const parsed = parseGameCSV(text);
      if (csvHasKeyAndSourceColumns(parsed.headers)) {
        toast.error(t('importMixedCollections'));
        return;
      }
      const known = buildKnownHeadersSet();
      const unknown = parsed.headers.filter((h) => !known.has(h.toLowerCase()));
      const { colToCode } = buildCsvColumnMap(parsed.headers);
      const rawNewline = findRawNewlineLanguages(parsed.rows, colToCode);

      // Always review before importing: the sheet carries the add-only vs
      // full-replace choice (default full-replace, every time) plus any warnings.
      setPendingImportFile(file);
      setUnknownHeaders(unknown);
      setRawNewlineLanguages(rawNewline);
      setPendingCollection(detectCsvCollection(parsed.headers));
      setImportMode('full-replace');
      setImportPreviews({});
      setImportWarnOpen(true);
      void fetchImportPreview(file, 'full-replace');
      return;
    } catch (err) {
      // Reading/parsing the file client-side failed (e.g. it became unreadable);
      // surface the failure rather than rejecting the promise unhandled.
      toast.error(t('importFailed', { message: (err as Error).message }));
      return;
    } finally {
      // Always reset so re-selecting the same file fires `onChange` again.
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleExport = async () => {
    if (!activeProject) return;
    // Pseudo is never a directly-selectable export column (see
    // exportableLanguages); the substitution control drives it via pseudoAs.
    const selectedLangs = exportLanguages ?? exportableLanguages;
    const params = new URLSearchParams();
    if (includeContext) params.set('includeContext', 'true');
    if (discardUntranslatable) params.set('discardUntranslatable', 'true');
    const forSpreadsheet = exportTarget === 'spreadsheet';
    if (forSpreadsheet) params.set('protectForSpreadsheets', 'true');
    // Only send the languages param when it differs from the full selectable set
    if (
      selectedLangs.length !== exportableLanguages.length ||
      selectedLangs.some((l) => !exportableLanguages.includes(l))
    ) {
      params.set('languages', selectedLangs.join(','));
    }
    if (pseudoAs !== 'none') params.set('pseudoAs', pseudoAs);
    if (effectiveExportCollection === 'client') params.set('collection', 'client');
    const query = params.toString();
    const path = query
      ? `/projects/${activeProject.id}/export?${query}`
      : `/projects/${activeProject.id}/export`;
    try {
      const baseName =
        effectiveExportCollection === 'client' ? `client-${activeProject.id}` : activeProject.id;
      await apiDownload(path, `${baseName}${forSpreadsheet ? '-spreadsheet' : ''}.csv`, {
        onResponse: (response) => {
          // Advisory warning (export still succeeded): some cells contain a
          // quote+comma/newline that mis-splits if this CSV is re-imported.
          const warnCount = Number(response.headers.get('X-Export-Roundtrip-Warnings') ?? '0');
          if (warnCount > 0) {
            const columns = response.headers.get('X-Export-Roundtrip-Columns') ?? '';
            toast.warning(t('exportRoundtripWarning', { count: warnCount, columns }));
          }
        },
      });
      setExportTarget('editor');
      // The guided first run's last step completes on a real download.
      useGuideStore.getState().markExported();
    } catch (err) {
      toast.error(t('exportFailed', { message: (err as Error).message }));
    }
  };

  const handleDownloadTemplate = async () => {
    if (!activeProject) return;
    const selectedLangs = exportLanguages ?? exportableLanguages;
    const params = new URLSearchParams({ template: 'true' });
    if (effectiveExportCollection === 'client') params.set('collection', 'client');
    if (
      selectedLangs.length !== exportableLanguages.length ||
      selectedLangs.some((l) => !exportableLanguages.includes(l))
    ) {
      params.set('languages', selectedLangs.join(','));
    }
    try {
      await apiDownload(
        `/projects/${activeProject.id}/export?${params.toString()}`,
        effectiveExportCollection === 'client'
          ? `template-client-${activeProject.id}.csv`
          : `${activeProject.id}-template.csv`,
      );
    } catch (err) {
      toast.error(t('exportFailed', { message: (err as Error).message }));
    }
  };

  const currentPreview = importPreviews[importMode];

  if (!activeProject) {
    return (
      <div className="p-8 text-muted-foreground text-center" data-testid="data-tab">
        <h2 className="mb-2 text-base font-semibold">{t('noProjectTitle')}</h2>
        <p>{t('noProjectBody')}</p>
      </div>
    );
  }

  return (
    <>
      <div
        className="mx-auto w-full max-w-screen-2xl grid grid-cols-1 lg:grid-cols-2 gap-4"
        data-testid="data-tab"
      >
        {/* Left: source + target languages */}
        <div className="space-y-4">
          {/* Source language */}
          <Card>
            <CardHeader>
              <CardTitle>{t('sourceLanguage')}</CardTitle>
            </CardHeader>
            <CardContent>
              <Select
                value={activeProject.sourceLanguage}
                onValueChange={(v) => {
                  if (v) handleSourceLanguageChange(v);
                }}
              >
                <SelectTrigger
                  className="w-64"
                  data-testid="source-language-select"
                  data-tour="source-language-select"
                >
                  <SelectValue>
                    {(v: string | null) => {
                      const lang = LANGUAGE_REGISTRY.find((l) => l.code === v);
                      return lang ? `${lang.name} (${lang.code})` : v;
                    }}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {LANGUAGE_REGISTRY.map((lang) => (
                    <SelectItem key={lang.code} value={lang.code}>
                      {lang.name} ({lang.code})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </CardContent>
          </Card>

          {/* Active target languages. The whole card is the tour's spotlight,
              so "Select all" in its header is inside it. */}
          <Card data-tour="target-languages">
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle>{t('targetLanguages')}</CardTitle>
                <Button
                  variant="link"
                  size="sm"
                  onClick={handleToggleAll}
                  data-testid="target-languages-toggle-all"
                >
                  {allChecked ? t('deselectAll') : t('selectAll')}
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-x-4 gap-y-2">
                {availableTargetLanguages.map((lang) => (
                  <div key={lang.code} className="flex items-center gap-2 text-sm">
                    <label
                      className="flex min-w-0 flex-1 items-center gap-2"
                      data-pseudo={lang.code === PSEUDO_LANGUAGE_CODE ? 'true' : undefined}
                    >
                      <Checkbox
                        id={`target-lang-${lang.code}`}
                        data-testid={`target-lang-${lang.code}`}
                        checked={currentLanguages.includes(lang.code)}
                        onCheckedChange={(checked) => tickLanguages([lang.code], checked === true)}
                      />
                      <span className="min-w-0 flex-1 truncate">{lang.name}</span>
                      <LangCodeChip code={lang.code} />
                    </label>
                    {lang.code === PSEUDO_LANGUAGE_CODE && <PseudoTestHelp />}
                  </div>
                ))}
              </div>
              {isDirty && (
                <div className="flex items-center gap-2 pt-1 border-t">
                  <Button
                    size="sm"
                    onClick={handleSaveLanguages}
                    disabled={savingLanguages}
                    data-testid="save-languages-button"
                    data-tour="save-languages-button"
                  >
                    {savingLanguages ? tCommon('saving') : tCommon('save')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setLanguageTicks(NO_TICKS)}
                    disabled={savingLanguages}
                  >
                    {t('discard')}
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right: CSV import + export */}
        <div className="space-y-4">
          {/* CSV import */}
          <Card>
            <CardHeader>
              <CardTitle>{t('importCsv')}</CardTitle>
            </CardHeader>
            <CardContent>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv"
                onChange={handleImport}
                className="hidden"
                data-testid="csv-file-input"
              />
              <Button
                onClick={() => fileInputRef.current?.click()}
                disabled={importing}
                data-testid="import-csv-button"
                data-tour="import-csv-button"
              >
                {importing ? t('importing') : t('chooseCsv')}
              </Button>

              {diffNotice && (
                <div
                  className="mt-3 p-3 bg-primary/5 rounded-md border border-primary/20 text-sm text-foreground"
                  data-testid="import-diff-notice"
                >
                  <div className="mb-2">
                    <strong>{t('importComplete')}</strong> —{' '}
                    {t('rowsProcessed', { count: diffNotice.imported })}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Badge variant="secondary">{t('new', { count: diffNotice.diff.new })}</Badge>
                    {diffNotice.mode === 'full-replace' && (
                      <Badge variant="destructive">
                        {t('removed', { count: diffNotice.diff.removed })}
                      </Badge>
                    )}
                    {(diffNotice.orphans ?? 0) > 0 && (
                      <Badge variant="destructive" data-testid="import-orphaned-badge">
                        {t('orphanedCount', { count: diffNotice.orphans })}
                      </Badge>
                    )}
                    <Badge variant="outline" data-testid="import-changed-badge">
                      {t('changed', { count: diffNotice.diff.changed })}
                    </Badge>
                    {(diffNotice.skippedRows ?? 0) + (diffNotice.ghostsBlocked ?? 0) > 0 && (
                      <Badge variant="outline" className="text-status-warn border-status-warn/40">
                        {t('skipped', {
                          count: (diffNotice.skippedRows ?? 0) + (diffNotice.ghostsBlocked ?? 0),
                        })}
                      </Badge>
                    )}
                    {(diffNotice.glossariesSkipped ?? 0) > 0 && (
                      <Badge variant="outline" className="text-status-warn border-status-warn/40">
                        {t('glossariesSkipped', { count: diffNotice.glossariesSkipped })}
                      </Badge>
                    )}
                    {(diffNotice.malformedRows ?? 0) > 0 && (
                      <Badge variant="destructive" data-testid="import-malformed-rows">
                        {t('malformedRows', { count: diffNotice.malformedRows })}
                      </Badge>
                    )}
                  </div>
                  {(diffNotice.orphans ?? 0) > 0 && (
                    <div className="mt-2 flex flex-col items-start gap-2">
                      {orphanBreakdown && (
                        <div
                          className="text-xs text-muted-foreground"
                          data-testid="import-orphan-breakdown"
                        >
                          {orphanBreakdown === 'loading'
                            ? t('orphanBreakdownLoading')
                            : orphanBreakdown.notPaired > 0
                              ? t('orphanBreakdownWithUnpaired', {
                                  numbersOnly: orphanBreakdown.numbersOnly,
                                  textChanged: orphanBreakdown.textChanged,
                                  noMatch: orphanBreakdown.noMatch,
                                  notPaired: orphanBreakdown.notPaired,
                                })
                              : t('orphanBreakdown', {
                                  numbersOnly: orphanBreakdown.numbersOnly,
                                  textChanged: orphanBreakdown.textChanged,
                                  noMatch: orphanBreakdown.noMatch,
                                })}
                        </div>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => useViewStore.getState().setActiveTab('orphans')}
                        data-testid="import-review-orphans"
                      >
                        {t('reviewOrphans')}
                      </Button>
                    </div>
                  )}
                  {(diffNotice.malformedRows ?? 0) > 0 && (
                    <div
                      className="mt-2 text-xs text-status-warn"
                      data-testid="import-malformed-notice"
                    >
                      {t('malformedRowsHelp')}
                    </div>
                  )}
                  {(diffNotice.activatedLanguages?.length ?? 0) > 0 && (
                    <div className="mt-2 text-xs" data-testid="import-activated-languages">
                      {t('activatedLanguages', {
                        languages: (diffNotice.activatedLanguages ?? [])
                          .map(
                            (code) => LANGUAGE_REGISTRY.find((l) => l.code === code)?.name ?? code,
                          )
                          .join(', '),
                      })}
                    </div>
                  )}
                  {(diffNotice.duplicateLanguageHeaders?.length ?? 0) > 0 && (
                    <div
                      className="mt-2 text-xs text-status-warn"
                      data-testid="import-duplicate-language-headers"
                    >
                      {t('duplicateLanguageHeaders', {
                        headers: (diffNotice.duplicateLanguageHeaders ?? []).join(', '),
                      })}
                    </div>
                  )}
                  {(diffNotice.rawNewlineLanguages?.length ?? 0) > 0 && (
                    <div
                      className="mt-2 text-xs text-status-warn"
                      data-testid="import-raw-newline-languages"
                    >
                      {t('rawNewlineLanguagesNotice', {
                        languages: (diffNotice.rawNewlineLanguages ?? [])
                          .map(
                            (code) => LANGUAGE_REGISTRY.find((l) => l.code === code)?.name ?? code,
                          )
                          .join(', '),
                      })}
                    </div>
                  )}
                  {diffNotice.snapshot && (
                    <div
                      className="mt-2 text-xs text-muted-foreground"
                      data-testid="import-snapshot-note"
                    >
                      {t('importSnapshotNote', {
                        date: new Date(diffNotice.snapshot.createdAt).toLocaleString(),
                      })}
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {/* CSV export */}
          <Card>
            <CardHeader>
              <CardTitle>{t('exportCsv')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {exportableLanguages.length > 0 && (
                <div>
                  <div className="flex items-center justify-between mb-0.5">
                    <p className="text-sm font-medium">{t('exportLanguages')}</p>
                    <Button
                      variant="link"
                      size="sm"
                      onClick={handleExportToggleAll}
                      data-testid="export-languages-select-all"
                    >
                      {allExportChecked ? t('deselectAll') : t('selectAll')}
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground mb-1.5">{t('exportLanguagesHint')}</p>
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-x-4 gap-y-2">
                    {exportableLanguages.map((code) => {
                      const lang = LANGUAGE_REGISTRY.find((l) => l.code === code);
                      return (
                        <label key={code} className="flex items-center gap-2 text-sm">
                          <Checkbox
                            checked={selectedExportLanguages.includes(code)}
                            onCheckedChange={(checked) => {
                              const base = exportLanguages ?? exportableLanguages;
                              setExportLanguages(
                                checked === true ? [...base, code] : base.filter((c) => c !== code),
                              );
                            }}
                          />
                          <span className="min-w-0 flex-1 truncate">{lang?.name ?? code}</span>
                          <LangCodeChip code={code} />
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
              {hasClientStrings && (
                <div data-testid="export-collection-control">
                  <p className="text-sm font-medium mb-1.5">{t('exportCollection')}</p>
                  <div
                    className="inline-flex rounded-lg border bg-muted p-0.5"
                    role="radiogroup"
                    aria-label={t('exportCollection')}
                  >
                    {(['main', 'client'] as const).map((c) => (
                      <button
                        key={c}
                        type="button"
                        role="radio"
                        aria-checked={effectiveExportCollection === c}
                        data-testid={`export-collection-${c}`}
                        onClick={() => setExportCollection(c)}
                        className={cn(
                          'cursor-pointer rounded-md px-3 py-1 text-sm transition-colors',
                          effectiveExportCollection === c
                            ? 'bg-background font-medium shadow'
                            : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {t(c === 'client' ? 'collectionClient' : 'collectionMain')}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <label className="flex items-center gap-1.5 text-sm">
                <Checkbox
                  data-testid="include-context-checkbox"
                  checked={includeContext}
                  onCheckedChange={(c) => setIncludeContext(c === true)}
                />
                {t('includeContext')}
              </label>
              <label className="flex items-center gap-1.5 text-sm">
                <Checkbox
                  data-testid="discard-untranslatable-checkbox"
                  checked={discardUntranslatable}
                  onCheckedChange={(c) => setDiscardUntranslatable(c === true)}
                />
                {t('discardUntranslatable')}
              </label>
              <div data-testid="export-target-control">
                <p className="text-sm font-medium mb-1.5">{t('exportTarget')}</p>
                <div
                  className="inline-flex rounded-lg border bg-muted p-0.5"
                  role="radiogroup"
                  aria-label={t('exportTarget')}
                >
                  {(['editor', 'spreadsheet'] as const).map((target) => (
                    <button
                      key={target}
                      type="button"
                      role="radio"
                      aria-checked={exportTarget === target}
                      data-testid={`export-target-${target}`}
                      onClick={() => setExportTarget(target)}
                      className={cn(
                        'cursor-pointer rounded-md px-3 py-1 text-sm transition-colors',
                        exportTarget === target
                          ? 'bg-background font-medium shadow'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {t(target === 'editor' ? 'exportTargetEditor' : 'exportTargetSpreadsheet')}
                    </button>
                  ))}
                </div>
                {exportTarget === 'spreadsheet' && (
                  <p
                    className="mt-1 text-xs text-muted-foreground"
                    data-testid="export-target-spreadsheet-note"
                  >
                    {t('exportTargetSpreadsheetNote')}
                  </p>
                )}
                {exportTarget === 'spreadsheet' && effectiveExportCollection === 'client' && (
                  <p className="mt-1 text-xs text-status-warn" data-testid="protect-client-warning">
                    {t('protectForSpreadsheetsClientWarning')}
                  </p>
                )}
              </div>
              {activeProject.activeLanguages.includes(PSEUDO_LANGUAGE_CODE) && (
                <div>
                  <p className="text-sm font-medium mb-1.5">{t('pseudoExportAs')}</p>
                  <Select value={pseudoAs} onValueChange={(v) => setPseudoAs(v ?? 'none')}>
                    <SelectTrigger data-testid="pseudo-export-as-select" className="max-w-xs">
                      <SelectValue>
                        {(v: string | null) =>
                          !v || v === 'none'
                            ? t('pseudoExportNone')
                            : (LANGUAGE_REGISTRY.find((l) => l.code === v)?.name ?? v)
                        }
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">{t('pseudoExportNone')}</SelectItem>
                      {activeProject.activeLanguages
                        .filter(
                          (code) =>
                            code !== activeProject.sourceLanguage && code !== PSEUDO_LANGUAGE_CODE,
                        )
                        .map((code) => {
                          const lang = LANGUAGE_REGISTRY.find((l) => l.code === code);
                          return (
                            <SelectItem key={code} value={code}>
                              {lang?.name ?? code}
                            </SelectItem>
                          );
                        })}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground mt-1">{t('pseudoExportHint')}</p>
                </div>
              )}
              <div className="flex gap-2">
                <Button
                  onClick={handleExport}
                  data-testid="export-csv-button"
                  data-tour="export-csv-button"
                >
                  {t('downloadCsv')}
                </Button>
                <Button
                  variant="outline"
                  onClick={handleDownloadTemplate}
                  data-testid="download-template-button"
                >
                  {t('downloadTemplate')}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      <Sheet open={importWarnOpen} onOpenChange={(open) => !open && closeImportWarn()}>
        <SheetContent side="bottom" className="max-w-md mx-auto rounded-t-xl px-6 pb-6">
          <SheetHeader className="text-center">
            <SheetTitle>{t('importWarningsTitle')}</SheetTitle>
            <SheetDescription data-testid="import-detected-collection">
              {/* The word that tells the two files apart stands out. */}
              <Trans
                t={t}
                i18nKey={pendingCollection === 'client' ? 'detectedClient' : 'detectedMain'}
                components={{ hl: <strong className="font-semibold text-primary" /> }}
              />
            </SheetDescription>
          </SheetHeader>
          <div
            className="mt-3 flex flex-col items-center gap-1.5 text-center"
            data-testid="import-mode-control"
          >
            <p className="text-sm font-medium">{t('importMode')}</p>
            <div
              className="inline-flex rounded-lg border bg-muted p-0.5"
              role="radiogroup"
              aria-label={t('importMode')}
            >
              {(['full-replace', 'add-only'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={importMode === m}
                  data-testid={`import-mode-${m}`}
                  onClick={() => selectImportMode(m)}
                  className={cn(
                    'cursor-pointer rounded-md px-3 py-1 text-sm transition-colors',
                    importMode === m
                      ? 'bg-background font-medium shadow'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {m === 'add-only' ? t('importModeAddOnly') : t('importModeFullReplace')}
                </button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {importMode === 'add-only'
                ? t('importModeAddOnlyHint')
                : t('importModeFullReplaceHint')}
            </p>
            {pendingCollection === 'main' &&
              importMode === 'full-replace' &&
              (currentPreview === 'loading' || (currentPreview?.orphans ?? 0) > 0) && (
                <p
                  className="text-xs text-status-warn mt-2"
                  data-testid="full-replace-orphan-notice"
                >
                  {currentPreview === 'loading'
                    ? t('fullReplacePreviewLoading')
                    : t('fullReplaceOrphanNotice', { count: currentPreview?.orphans ?? 0 })}
                </p>
              )}
            {/* Said when something moves to the Orphans tab, or when the preview
                could not tell (then the general rule is said instead). */}
            {pendingCollection === 'client' &&
              (currentPreview == null ||
                currentPreview === 'loading' ||
                currentPreview.changed + currentPreview.orphans > 0) && (
                <div
                  className="text-xs text-status-warn mt-2 space-y-1"
                  data-testid="client-import-notice"
                >
                  {currentPreview == null && (
                    <p>
                      {importMode === 'add-only'
                        ? t('clientImportAddOnlyNotice')
                        : t('clientImportFullReplaceNotice')}
                    </p>
                  )}
                  {currentPreview === 'loading' && <p>{t('fullReplacePreviewLoading')}</p>}
                  {currentPreview && currentPreview !== 'loading' && (
                    // Plain text; only the counts keep the warning colour.
                    <p className="text-foreground" data-testid="client-import-preview-counts">
                      <Trans
                        t={t}
                        i18nKey={
                          importMode === 'add-only'
                            ? 'clientImportPreviewCountsAddOnly'
                            : 'clientImportPreviewCounts'
                        }
                        values={{
                          changed: currentPreview.changed,
                          orphans: currentPreview.orphans,
                        }}
                        components={{ n: <span className="text-status-warn" /> }}
                      />
                    </p>
                  )}
                </div>
              )}
          </div>
          {unknownHeaders.length > 0 && (
            <p
              className="mt-3 text-sm text-status-warn"
              data-testid="import-unknown-headers-warning"
            >
              {t('unknownHeadersSummary', { headers: unknownHeaders.join(', ') })}
            </p>
          )}
          {currentPreview &&
            currentPreview !== 'loading' &&
            currentPreview.formulaGuardCells > 0 && (
              <p
                className="mt-3 text-sm text-status-warn"
                data-testid={
                  pendingCollection === 'client'
                    ? 'import-formula-guard-kept'
                    : 'import-formula-guard-removed'
                }
              >
                {t(
                  pendingCollection === 'client'
                    ? 'formulaGuardKeptNotice'
                    : 'formulaGuardRemovedNotice',
                  { cells: currentPreview.formulaGuardCells },
                )}
              </p>
            )}
          {rawNewlineLanguages.length > 0 && (
            <div className="mt-3 text-sm" data-testid="import-raw-newline-warning">
              <p className="text-status-warn">
                {t('rawNewlineSummary', { count: rawNewlineLanguages.length })}
              </p>
              {/* The list stays one click away for whoever fixes the file. */}
              <details className="mt-1 text-muted-foreground">
                <summary className="cursor-pointer text-xs">{t('rawNewlineShowLanguages')}</summary>
                <p className="mt-1 text-xs">
                  {rawNewlineLanguages
                    .map((code) => LANGUAGE_REGISTRY.find((l) => l.code === code)?.name ?? code)
                    .join(', ')}
                </p>
              </details>
            </div>
          )}
          <SheetFooter className="mt-4 flex gap-2">
            <Button variant="outline" data-testid="cancel-import" onClick={closeImportWarn}>
              {t('cancelImport')}
            </Button>
            <Button
              data-testid="confirm-import"
              data-tour="confirm-import"
              onClick={async () => {
                setImportWarnOpen(false);
                const file = pendingImportFile;
                const mode = importMode;
                setPendingImportFile(null);
                setUnknownHeaders([]);
                setRawNewlineLanguages([]);
                setImportPreviews({});
                setImportMode('full-replace');
                if (file) await doImport(file, mode);
              }}
            >
              {t('continueImport')}
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </>
  );
}
