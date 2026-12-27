import * as React from 'react';
import { projectTargetLanguages } from '@zercade-dev/narn-shared';
import { useProjectStore } from '@/stores/project-store';
import { useStringStore } from '@/stores/string-store';

export type PickerPromptTask =
  'translate' | 'judge' | 'source-review' | 'glossary-gen' | 'category-gen';

const PROMPT_OVERHEAD_TOKENS: Record<PickerPromptTask, number> = {
  translate: 1500,
  judge: 1200,
  'source-review': 1000,
  'glossary-gen': 800,
  'category-gen': 800,
};

/** Project targets and a rough estimate of the entire scope, before batching. */
export function useModelPickerContext(
  projectId?: string | null,
  task?: PickerPromptTask,
): { targetLanguages?: readonly string[]; promptTokensEstimate?: number } {
  const projects = useProjectStore((s) => s.projects);
  const activeProjectId = useProjectStore((s) => s.activeProjectId);
  const entries = useStringStore((s) => s.entries);
  const loadedProjectId = useStringStore((s) => s.loadedProjectId);
  const selectedProjectId = projectId === undefined ? activeProjectId : projectId;

  return React.useMemo(() => {
    if (selectedProjectId === null) return {};

    const project = projects.find((p) => p.id === selectedProjectId);
    if (!project) return { targetLanguages: [] };

    const targetLanguages = projectTargetLanguages(project);
    if (loadedProjectId !== project.id || !task || entries.length === 0) {
      return { targetLanguages };
    }

    return {
      targetLanguages,
      promptTokensEstimate:
        Math.ceil(entries.reduce((sum, entry) => sum + entry.sourceText.length, 0) / 4) +
        PROMPT_OVERHEAD_TOKENS[task],
    };
  }, [selectedProjectId, projects, entries, loadedProjectId, task]);
}
