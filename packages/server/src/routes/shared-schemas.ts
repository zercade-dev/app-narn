import { z } from 'zod';

/**
 * An id, a language or the name of a model. Texts and runs store what a request
 * names, and lists of them read it again, so nothing may be endless.
 */
export const idSchema = z.string().max(300);

/**
 * The languages of a run or a preview. The work is texts times languages, so
 * the list is limited, far above what a project can have, and a repeated
 * language counts once.
 */
export const targetLanguagesSchema = z
  .array(idSchema)
  .min(1)
  .max(100)
  .transform((languages) => [...new Set(languages)]);
