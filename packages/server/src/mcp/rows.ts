import { z } from 'zod';
import { ToolError } from './tool-error.js';

/**
 * A list of rows, each a list of texts. Described to agents as such, but every
 * value is accepted: one odd cell must not cost an agent all the others.
 */
export const rowsInput = (description: string) =>
  z
    .any()
    .meta({ type: 'array', items: { type: 'array', items: { type: 'string' } } })
    .describe(description);

/** Reads what arrived for {@link rowsInput}. Some agents send the list as text. */
export function readRows(name: string, value: unknown): unknown[] {
  let rows = value ?? [];
  if (typeof rows === 'string') {
    try {
      rows = JSON.parse(rows);
    } catch {
      throw new ToolError(`${name} is not valid JSON. Nothing was saved.`);
    }
  }
  if (!Array.isArray(rows)) throw new ToolError(`${name} has to be a list of rows.`);
  return rows;
}

/** Whether a text can be stored: the database takes no NUL and no half of an emoji. */
export const isStorable = (text: string): boolean =>
  !text.includes('\0') && !/\p{Surrogate}/u.test(text);

/** Why {@link readCell} returns nothing. */
export const NOT_A_TEXT = 'not a text, or it has a broken character';

/** A cell as text: `null` and nothing become "", numbers their digits. */
export function readCell(value: unknown): string | undefined {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return isStorable(value) ? value : undefined;
  return typeof value === 'number' || typeof value === 'boolean' ? String(value) : undefined;
}

/** An argument that is stored as text. */
export const textInput = (max: number) =>
  z.string().max(max).refine(isStorable, { error: 'has a broken character' });

export const projectNameInput = textInput(128).trim().min(1);
