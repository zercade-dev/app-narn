import { csvImporter, type ImportDiff } from '../modules/M2-csv-importer.js';
import { getGlobalConfigStore, getProjectStore, getStringStore } from '../storage/registry.js';
import { languageConfig } from '../modules/M4-language-config.js';
import { orphanManager } from '../modules/M11-orphan-manager.js';
import { assignGlossaryIds } from '../modules/M20-glossary-assigner.js';
import { getOrphanIds, setOrphanIds } from '../modules/orphan-id-store.js';
import { logger } from '../modules/M15-console-logger.js';
import { createSnapshot } from '../modules/auto-snapshot.js';
import { prepareAgentImport, type AgentImportReport, type TextCheck } from './agent-import.js';
import { assertStringEntryCapacity } from './tenant-storage-quota.js';
import {
  DEFAULT_OVERFLOW_RATIO,
  isClientEntryId,
  type CsvCollection,
  type StringEntry,
} from '@zercade-dev/narn-shared';

/** Compact, JSON-friendly counts derived from an {@link ImportDiff}. */
export interface ImportDiffSummary {
  new: number;
  changed: number;
  removed: number;
}

/** How a CSV import treats entries missing from the file. */
export type ImportMode = 'add-only' | 'full-replace';

export interface ImportPipelineResult {
  imported: number;
  diff: ImportDiffSummary;
  orphans: number;
  unrecognizedHeaders: string[];
  duplicateLanguageHeaders: string[];
  skippedRows: number;
  /** Rows dropped for mis-splitting on the CSV dialect's quote ambiguity. */
  malformedRows: number;
  ghostsBlocked: number;
  glossariesSkipped: number;
  /**
   * Languages auto-activated because their CSV column carried translations but
   * they were not yet active on the project. On dry runs this reports what
   * WOULD be activated (nothing is written).
   */
  activatedLanguages: string[];
  /**
   * Language codes (LANGUAGE_REGISTRY order) with at least one cell
   * containing a raw newline byte in a language-mapped column. Advisory only
   * — present on both dry-run and real-run results.
   */
  rawNewlineLanguages: string[];
  /**
   * Main: cells whose leading formula-guard apostrophe was removed. Client:
   * cells beginning with an apostrophe and a trigger, kept as written.
   */
  formulaGuardCells: number;
  /** Pre-import safety snapshot; absent on dry runs (nothing is written) and for agents. */
  snapshot?: { id: string; createdAt: string };
  /** Mode this pipeline ran (or, on dry runs, would run) under. */
  mode: ImportMode;
  /** Which string collection the file belongs to, detected from its headers. */
  collection: CsvCollection;
  /** Only for the import of an agent. */
  agent?: AgentImportReport;
}

/**
 * What is special when an agent brings in a file. It never replaces a stored
 * translation or note, in either mode, and the texts it fills in are stored as
 * the agent's own, so they wait for a person to review them.
 */
export interface AgentImport {
  /** A text with errors is stored as one that has failed its check. */
  check: TextCheck;
  /** Gets the result before anything is written, also in a dry run. Throws to stop the import. */
  approve(planned: ImportPipelineResult): void;
  /** Takes the place of the pre-import snapshot of the project, which has these strings. */
  backUp(stored: readonly StringEntry[]): Promise<string>;
}

function summarizeDiff(diff: ImportDiff): ImportDiffSummary {
  // A superseding client entry sits in both newEntries and changed; count it once.
  const changedIds = new Set(diff.changed.map((e) => e.id));
  return {
    new: diff.newEntries.filter((e) => !changedIds.has(e.id)).length,
    changed: diff.changed.length,
    removed: diff.removed.length,
  };
}

/**
 * Single code path for the CSV import pipeline, used by the manual upload
 * route (`POST /:id/import`) and by agents:
 *
 * importCSV → assignGlossaryIds → bulkUpsert → orphan detection.
 *
 * With `dryRun: true` nothing is written: the CSV is parsed and diffed against
 * the current store, orphans are counted, and the result is returned for
 * preview.
 */
export async function runImportPipeline(
  projectId: string,
  csvContent: string,
  opts?: { dryRun?: boolean; mode?: ImportMode; agent?: AgentImport },
): Promise<ImportPipelineResult> {
  const dryRun = opts?.dryRun === true;
  const mode: ImportMode = opts?.mode ?? 'add-only';
  const agent = opts?.agent;

  const previousEntries = await getStringStore().load(projectId);
  const globalSettings = await getGlobalConfigStore()
    .getSettings()
    .catch(() => ({}));
  const defaultOverflowRatio =
    (globalSettings as { overflowRatio?: number }).overflowRatio ?? DEFAULT_OVERFLOW_RATIO;

  const file = await csvImporter.importCSV(csvContent, projectId, { defaultOverflowRatio });
  const { entries, diff, skippedRows, malformedRows, collection } = file;

  // Per-tenant stored-entry ceiling, charged on what this import would ADD, so
  // a re-import that only updates existing rows is never refused. Ahead of the
  // dry-run return as well: a preview must not promise an apply that the same
  // check would then reject.
  await assertStringEntryCapacity(getStringStore(), diff.newEntries.length);

  // Full replace orphans everything the file dropped from its own collection;
  // add-only orphans only the rows a changed client string superseded.
  const orphanDiff = mode === 'full-replace' ? diff : { ...diff, removed: diff.superseded };
  const orphans = orphanManager.detectOrphans(orphanDiff, previousEntries);
  const orphanIds = orphans.map((o) => o.id);

  // Languages whose column carries translations but are not active yet —
  // activated on apply so the imported data is immediately visible.
  const project = await getProjectStore().loadProject(projectId);
  const activeSet = new Set(project.activeLanguages);
  const activatedLanguages = file.languagesWithData.filter(
    (code) => !activeSet.has(code) && code !== project.sourceLanguage,
  );

  const planned: ImportPipelineResult = {
    imported: entries.length,
    diff: summarizeDiff(diff),
    orphans: orphans.length,
    unrecognizedHeaders: file.unrecognizedHeaders,
    duplicateLanguageHeaders: file.duplicateLanguageHeaders,
    skippedRows,
    malformedRows,
    ghostsBlocked: 0,
    glossariesSkipped: 0,
    activatedLanguages,
    rawNewlineLanguages: file.rawNewlineLanguages,
    formulaGuardCells: file.formulaGuardCells,
    mode,
    collection,
  };
  if (agent) {
    planned.agent = await prepareAgentImport(file, previousEntries, agent.check);
    agent.approve(planned);
  }
  if (dryRun) return planned;

  // Automatic safety snapshot (pre-import): taken BEFORE any store write so a
  // bad CSV can be rolled back from the Backup tab. Awaited deliberately — the
  // snapshot must be fully persisted (the PG backup row) before the first write;
  // never race them.
  if (agent) {
    planned.agent!.backup = await agent.backUp(previousEntries);
  } else {
    const { id, createdAt } = await createSnapshot(projectId, 'pre-import');
    planned.snapshot = { id, createdAt };
  }

  // Auto-assign applicable glossaries to each entry based on source text matching
  const { glossariesSkipped } = await assignGlossaryIds(projectId, entries);
  const { ghostsBlocked } = await getStringStore().bulkUpsert(projectId, entries, {
    overwriteTranslations: mode === 'full-replace',
    ...(agent && { keepTexts: true }),
  });

  // Soft-delete the orphaned rows by stamping orphanedAt, and surface them in
  // the Relink tab via the in-memory list. Add-only leaves rows missing from
  // the file fully live; only rows a changed client string superseded are
  // orphaned. The other collection's in-memory orphans are left untouched.
  if (orphanIds.length > 0) {
    await getStringStore().markOrphaned(projectId, orphanIds, Date.now());
  }
  const otherCollectionOrphans = getOrphanIds(projectId).filter(
    (id) => isClientEntryId(id) !== (collection === 'client'),
  );
  setOrphanIds(projectId, [...orphanIds, ...otherCollectionOrphans]);

  if (activatedLanguages.length > 0) {
    await languageConfig.setActiveLanguages(projectId, [
      ...project.activeLanguages,
      ...activatedLanguages,
    ]);
  }

  logger.info('CSV imported', {
    projectId,
    total: entries.length,
    newCount: diff.newEntries.length,
    removed: diff.removed.length,
    orphans: orphans.length,
    skippedRows,
    malformedRows,
    ghostsBlocked,
    glossariesSkipped,
    activatedLanguages,
    mode,
    collection,
  });

  return { ...planned, ghostsBlocked, glossariesSkipped };
}
