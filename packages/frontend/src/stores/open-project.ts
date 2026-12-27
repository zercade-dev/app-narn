import { useProjectStore } from './project-store.js';

/**
 * Whether another project is open. The run list, its poll and the rows stay with
 * the open one: neither what is still asked for the project before it nor an
 * answer that comes late takes them back.
 */
export function wasLeft(projectId: string): boolean {
  const { activeProjectId } = useProjectStore.getState();
  return activeProjectId !== null && activeProjectId !== projectId;
}
