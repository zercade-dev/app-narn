import { z } from 'zod';
import type { ExchangePart, KeyInfo, RefusedText } from '../protocol.js';

type Part<K extends string> = Extract<ExchangePart, Record<K, unknown>>;

/** What the web version answered to an exchange, sorted. */
export interface WebAnswer {
  start: Part<'start'>['start'];
  refused: RefusedText[];
  project?: Part<'project'>;
  glossaries?: Part<'glossaries'>;
  entries: Part<'entry'>[];
  end: Part<'end'>['end'];
}

const access = z.looseObject({
  role: z.enum(['owner', 'collaborator']),
  writable: z.array(z.string()),
  permissions: z.array(z.string()),
});

const keyInfo = z.object({
  key: z.looseObject({
    name: z.string(),
    permissions: z.array(z.string()),
    expiresAt: z.string(),
  }),
  projects: z.array(
    z.looseObject({
      id: z.string(),
      name: z.string(),
      sourceLanguage: z.string(),
      languages: z.array(z.string()),
      access,
    }),
  ),
});

/** What the web version said about a key, if it makes sense here. */
export const readKeyInfo = (json: unknown): KeyInfo | undefined =>
  keyInfo.safeParse(json).data as KeyInfo | undefined;

const texts = z.record(
  z.string(),
  z.looseObject({ text: z.string(), status: z.string().default('translated') }),
);
/**
 * Only what a copy can't do without. The rest is stored as it comes, also if it's new.
 * A string from an old backup may lack something, which is no reason to do without a copy.
 */
const parts = z.array(
  z.union([
    z.object({
      entry: z.looseObject({
        id: z.string().min(1),
        sourceText: z.string(),
        translations: texts.default({}),
        lqaResults: z
          .record(z.string(), z.looseObject({ issues: z.array(z.unknown()).default([]) }))
          .default({}),
      }),
      authors: z.record(z.string(), z.looseObject({ at: z.number() })).optional(),
    }),
    z.object({
      start: z.object({ full: z.boolean(), access }),
    }),
    z.object({
      refused: z.array(z.object({ id: z.string(), language: z.string(), reason: z.string() })),
    }),
    z.object({
      project: z.looseObject({
        id: z.string(),
        name: z.string(),
        sourceLanguage: z.string(),
        activeLanguages: z.array(z.string()),
      }),
      digest: z.string(),
    }),
    z.object({
      glossaries: z.array(z.looseObject({ id: z.string(), terms: z.array(z.unknown()) })),
      overrides: z.record(z.string(), z.boolean()),
      digest: z.string(),
    }),
    z.object({ end: z.object({ cursor: z.string(), strings: z.string() }) }),
  ]),
);

/** Sorts the parts of an answer. Without its start or its end there is none. */
export function readAnswer(json: unknown): WebAnswer | undefined {
  const { data } = parts.safeParse(json);
  const list = data as ExchangePart[] | undefined;
  const first = list?.at(0);
  const last = list?.at(-1);
  if (!list || !first || !last || !('start' in first) || !('end' in last)) return undefined;
  const answer: WebAnswer = { start: first.start, refused: [], entries: [], end: last.end };
  for (const part of list) {
    if ('entry' in part) answer.entries.push(part);
    else if ('refused' in part) answer.refused = part.refused;
    else if ('project' in part) answer.project = part;
    else if ('glossaries' in part) answer.glossaries = part;
  }
  return answer;
}
