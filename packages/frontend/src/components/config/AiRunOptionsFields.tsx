/**
 * Shared per-run AI module → model → reasoning-effort field group, used by the
 * AI-review dialog, the stage-details tab and the Orphans tab's AI options.
 * Purely controlled: the caller owns the module list filtering, the default-derivation chain, and the
 * module-switch reset semantics (clear model so it auto-picks, drop the stale
 * effort) — this component only renders the three fields. Ids and testids
 * derive from `idPrefix` so existing per-dialog test hooks are preserved.
 */
import type { PickerPromptTask } from '@/hooks/use-model-picker-context';
import { Label } from '../ui/label';
import { ModuleSelect, type ModuleSelectOption } from '../ui/module-select';
import { ModuleModelSelector } from './ModuleModelSelector.js';
import { ModuleReasoningEffortSelect } from './ModuleReasoningEffortSelect.js';

export interface AiRunOptionsFieldsProps {
  /** Prefix for ids/testids, e.g. `ai-review` → `ai-review-module-trigger`. */
  idPrefix: string;
  /** Modules to offer — already capability-filtered and enabled-gated by the caller. */
  modules: readonly ModuleSelectOption[];
  moduleId: string;
  model: string;
  /** Current effort; `''` means "model default" (no override sent). */
  reasoningEffort: string;
  onModuleChange: (id: string) => void;
  onModelChange: (model: string) => void;
  onReasoningEffortChange: (effort: string) => void;
  /** Per-module globally-configured model map (seeds the model auto-pick). */
  configuredModels: Record<string, string>;
  moduleLabel: string;
  modelLabel: string;
  reasoningEffortLabel: string;
  modulePlaceholder?: string;
  /** Shown right under the module, e.g. `FreewayLeftOutNote`. */
  moduleNote?: React.ReactNode;
  /** Scope and task forwarded to the model picker. */
  projectId?: string | null;
  targetLanguages?: readonly string[];
  promptTask?: PickerPromptTask;
  /**
   * Suppress the model + reasoning-effort fields even though a module is
   * selected — for a module that picks its own model (e.g. NARN Freeway),
   * rendering them would mount `ModuleModelSelector` for a module with no
   * `/api/modules/:id/models` route, producing a spurious 404 error state.
   * The caller decides when this applies (a dialog-local gate, not something
   * this shared component infers) and is responsible for any explanatory
   * text shown in the fields' place.
   */
  hideModelFields?: boolean;
}

export function AiRunOptionsFields({
  idPrefix,
  modules,
  moduleId,
  model,
  reasoningEffort,
  onModuleChange,
  onModelChange,
  onReasoningEffortChange,
  configuredModels,
  moduleLabel,
  modelLabel,
  reasoningEffortLabel,
  modulePlaceholder,
  moduleNote,
  projectId,
  targetLanguages,
  promptTask,
  hideModelFields,
}: Readonly<AiRunOptionsFieldsProps>): React.JSX.Element {
  return (
    <>
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-module`}>{moduleLabel}</Label>
        <ModuleSelect
          id={`${idPrefix}-module`}
          triggerTestId={`${idPrefix}-module-trigger`}
          value={moduleId}
          onValueChange={onModuleChange}
          modules={modules}
          placeholder={modulePlaceholder}
        />
        {moduleNote}
      </div>

      {moduleId && !hideModelFields && (
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-model`}>{modelLabel}</Label>
          <ModuleModelSelector
            key={moduleId}
            id={`${idPrefix}-model`}
            moduleId={moduleId}
            value={model}
            onValueChange={onModelChange}
            preferredModel={configuredModels[moduleId]}
            projectId={projectId}
            targetLanguages={targetLanguages}
            promptTask={promptTask}
          />
        </div>
      )}

      {moduleId && !hideModelFields && (
        <ModuleReasoningEffortSelect
          id={`${idPrefix}-reasoning-effort`}
          moduleId={moduleId}
          model={model}
          value={reasoningEffort}
          onChange={onReasoningEffortChange}
          label={reasoningEffortLabel}
        />
      )}
    </>
  );
}
