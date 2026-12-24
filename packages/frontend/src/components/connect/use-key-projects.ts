import type { TFunction } from 'i18next';
import { displayName } from '../../lib/project-display.js';
import { accessFor, useProjectStore } from '../../stores/project-store.js';
import { useVaultStore } from '../../stores/vault-store.js';

export interface KeyProject {
  id: string;
  /** The name people know from the sidebar. */
  name: string;
  /** Other people work in it, or did once. */
  isShared: boolean;
}

/** Every project a key can reach. */
export function useKeyProjects(): KeyProject[] {
  const projects = useProjectStore((s) => s.projects);
  const access = useProjectStore((s) => s.access);
  const ownerNicknames = useProjectStore((s) => s.ownerNicknames);
  const selfNickname = useProjectStore((s) => s.selfNickname);
  const cloudManaged = useVaultStore((s) => s.cloudManaged ?? false);
  return projects.map(({ id, name }) => {
    const { role, sharedEver } = accessFor({ access }, id);
    const ownerNickname = ownerNicknames[id] ?? null;
    return {
      id,
      name: displayName({ name, role, ownerNickname, selfNickname, cloudManaged }),
      isShared: role === 'collaborator' || sharedEver,
    };
  });
}

const NAMED = 5;

/** Some people have a hundred projects, so only the first few appear by name. */
export function someNames(names: string[], t: TFunction<'connect'>): string {
  const more = names.length - NAMED;
  // One more name is as short as "and 1 more".
  return more > 1 ? t('more', { names: names.slice(0, NAMED).join(', '), more }) : names.join(', ');
}
