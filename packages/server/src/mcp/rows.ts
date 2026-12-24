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

/** A cell as text: `null` and nothing become "", numbers their digits. */
export function readCell(value: unknown): string | undefined {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  return typeof value === 'number' || typeof value === 'boolean' ? String(value) : undefined;
}
