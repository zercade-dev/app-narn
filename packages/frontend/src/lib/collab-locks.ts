/**
 * The single UI-side write-lock question. Wraps the shared `can()` decision
 * function (`@zercade-dev/narn-shared`'s `types/access.ts`) so components
 * never re-derive per-language write rules themselves. Server enforcement is the
 * real authorization boundary (RLS + route guards) — this is honest-UI only,
 * so a locked control never even offers a save the server would reject.
 */
import { can, type RunStatus } from '@zercade-dev/narn-shared';
import type { ProjectAccessInfo } from '../stores/project-store.js';

/** True when the current access may WRITE `language` (owners: always). */
export function canWriteLanguage(access: ProjectAccessInfo, language: string): boolean {
  return can(
    { role: access.role, writableLanguages: access.writableLanguages },
    { type: 'write-language', language },
  );
}

/**
 * True when the access may write every one of `languages`. Repeating or undoing
 * a run needs that: a collaborator can lose a language after it.
 */
export function canWriteAll(access: ProjectAccessInfo, languages: readonly string[]): boolean {
  return languages.every((language) => canWriteLanguage(access, language));
}

/** True when a review of the run has at least one language the access may write. */
export function canReviewRun(access: ProjectAccessInfo, { request }: RunStatus): boolean {
  const languages = request?.targetLanguages ?? [];
  return languages.length === 0 || languages.some((language) => canWriteLanguage(access, language));
}

/**
 * What the access may do with anything other than translations, like terms of the
 * glossary. In a copy that is nothing, because only its translations are synced.
 */
export function beyondTranslations(access: ProjectAccessInfo): ProjectAccessInfo {
  return access.isCopy ? { ...access, writableLanguages: [] } : access;
}

/** Languages of `all` the access may write (order-preserving). */
export function writableSubset(access: ProjectAccessInfo, all: readonly string[]): string[] {
  return all.filter((lang) => canWriteLanguage(access, lang));
}
