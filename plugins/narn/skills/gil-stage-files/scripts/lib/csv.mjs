/** Writes the CSV files of the Miliastra Wonderland editor, which NARN reads, too. */
import { LANGUAGES } from './save.mjs';

const NAME_BY_CODE = new Map(LANGUAGES.map(({ code, name }) => [code, name]));

const writeCell = (value) =>
  /[",\r\n]|^ | $/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;

/** These entries of a table as CSV, byte for byte like the editor's own export. */
export function toCsv({ kind, languages }, entries) {
  const isClient = kind === 'client';
  const headers = [
    isClient ? 'Text Mapping ID' : 'Source',
    'Need translation?',
    'English',
    ...languages.map((code) => NAME_BY_CODE.get(code)),
  ];
  const rows = entries.map((entry) => [
    isClient ? entry.key : entry.sources.join(','),
    entry.needsTranslation ? 'TRUE' : 'FALSE',
    entry.source,
    ...languages.map((code) => entry.texts[code] ?? ''),
  ]);
  return `\ufeff${[headers, ...rows].map((cells) => `${cells.map(writeCell).join(',')}\r\n`).join('')}`;
}
