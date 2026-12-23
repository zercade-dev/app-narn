#!/usr/bin/env node
/**
 * Reads and writes the translatable text of a Miliastra Wonderland stage save (.gil).
 * Needs Node 20 or newer and nothing else. Run `node gil.mjs help` for the commands.
 */
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { writeCsv } from './lib/csv.mjs';
import {
  KEY_HEADER,
  NEEDS_HEADER,
  SOURCE_HEADER,
  checkText,
  nameEntries,
  readEdits,
} from './lib/edits.mjs';
import { LANGUAGES, SaveError, openSave, writeTexts } from './lib/save.mjs';

const HELP = `Reads and writes the translatable text of a stage save (.gil).

  node gil.mjs info <save>
      What the save holds: languages, how many texts, and how many are missing.
      --json            the same as JSON

  node gil.mjs list <save>
      Texts marked as needing translation, one JSON object per line.
      --missing es,fr   only those without a Spanish or a French text
      --show es,fr      add these languages to each line
      --table stage     only stage text; "client" for Script Text Variables
      --search word     only texts that contain this word
      --all             also texts marked as not needing translation
      --limit 50        how many lines (default 50)
      --from 50         where to start

  node gil.mjs export <save> --out <folder>
      Writes <save>.main.csv and <save>.client.csv, the same files the editor exports.

  node gil.mjs apply <save> <edits...> --out <new save>
      Writes translations into a copy of the save. Edits are CSV files, or JSON Lines like
      {"id": "#1a2b3c4d", "es": "Hola"} with the ids that "list" prints.
      --dry-run         only report
      --only-missing    keep translations that already exist
      --set-needed      also copy the "Need translation?" column of a CSV
      --allow-empty     let an empty text erase a translation
      --strict          write nothing when a text has a problem
      --force           replace the new file if it exists

  node gil.mjs check <save>
      Lists texts that are too long or lost a placeholder, a tag or a line break.
`;

const CODES = new Set(LANGUAGES.map(({ code }) => code));
const NAME_BY_CODE = new Map(LANGUAGES.map(({ code, name }) => [code, name]));
const TABLES = ['stage', 'client'];

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function readFile(name) {
  try {
    return readFileSync(name);
  } catch (error) {
    throw new SaveError(`${name} could not be read (${error.code ?? error.message}).`);
  }
}

function open(name) {
  if (!name) throw new SaveError('Say which save to use.');
  return openSave(readFile(name));
}

function languageList(value) {
  const codes = (value ?? '')
    .split(',')
    .map((code) => code.trim())
    .filter(Boolean);
  const unknown = codes.find((code) => !CODES.has(code));
  if (unknown) {
    throw new SaveError(`"${unknown}" is not a language code. Use: ${[...CODES].join(', ')}.`);
  }
  return codes;
}

function wholeNumber(value, name) {
  if (!/^\d+$/.test(value)) throw new SaveError(`--${name} needs a whole number.`);
  return Number(value);
}

function summarize(table) {
  const needed = table.entries.filter((entry) => entry.needsTranslation);
  const missing = {};
  for (const code of table.languages) {
    const left = needed.filter((entry) => !entry.texts[code]).length;
    if (left > 0) missing[code] = left;
  }
  return { entries: table.entries.length, needTranslation: needed.length, missing };
}

function info([name], { json }) {
  const save = open(name);
  const languages = (save.tables.stage ?? save.tables.client).languages;
  const tables = Object.fromEntries(
    TABLES.filter((kind) => save.tables[kind]).map((kind) => [kind, summarize(save.tables[kind])]),
  );
  if (json) {
    console.log(JSON.stringify({ languages, ...tables }));
    return;
  }
  console.log(`Languages: ${languages.join(', ')}`);
  for (const [kind, { entries, needTranslation, missing }] of Object.entries(tables)) {
    const left = Object.entries(missing).map(([code, n]) => `${code} ${n}`);
    console.log(
      `${kind === 'stage' ? 'Stage text' : 'Script text'}: ${count(entries, 'entry', 'entries')}, ` +
        `${needTranslation} marked as needing translation. ` +
        (left.length > 0 ? `Missing: ${left.join(', ')}.` : 'Nothing missing.'),
    );
  }
}

function list([name], options) {
  const save = open(name);
  const missing = languageList(options.missing);
  const show = languageList(options.show);
  const limit = wholeNumber(options.limit, 'limit');
  const from = wholeNumber(options.from, 'from');
  if (options.table && !TABLES.includes(options.table)) {
    throw new SaveError('--table is "stage" or "client".');
  }
  const word = options.search?.toLowerCase();
  const found = [...nameEntries(save)].filter(
    ([id, { table, entry }]) =>
      (!options.table || table === options.table) &&
      (options.all || entry.needsTranslation) &&
      (missing.length === 0 || missing.some((code) => !entry.texts[code])) &&
      (!word ||
        [id, entry.source, ...Object.values(entry.texts)].some((t) =>
          t.toLowerCase().includes(word),
        )),
  );
  const page = found.slice(from, from + limit);
  for (const [id, { entry }] of page) {
    const shown = Object.fromEntries(show.map((code) => [code, entry.texts[code] ?? '']));
    console.log(JSON.stringify({ id, text: entry.source, ...shown }));
  }
  const next = from + page.length;
  console.error(
    `${page.length} of ${found.length} listed.` +
      (next < found.length ? ` Continue with --from ${next}.` : ''),
  );
}

function exportCsv([name], { out }) {
  const save = open(name);
  if (!out) throw new SaveError('Say where to write the files with --out <folder>.');
  const base = path.basename(name).replace(/\.gi[la]$/i, '');
  for (const [kind, suffix] of [
    ['stage', 'main'],
    ['client', 'client'],
  ]) {
    const table = save.tables[kind];
    if (!table) continue;
    const isClient = kind === 'client';
    const first = isClient ? KEY_HEADER : SOURCE_HEADER;
    const headers = [
      first,
      NEEDS_HEADER,
      'English',
      ...table.languages.map((c) => NAME_BY_CODE.get(c)),
    ];
    const rows = table.entries.map((entry) => ({
      [first]: isClient ? entry.key : entry.sources.join(','),
      [NEEDS_HEADER]: entry.needsTranslation ? 'TRUE' : 'FALSE',
      English: entry.source,
      ...Object.fromEntries(
        table.languages.map((c) => [NAME_BY_CODE.get(c), entry.texts[c] ?? '']),
      ),
    }));
    const file = path.join(out, `${base}.${suffix}.csv`);
    writeFileSync(file, writeCsv(headers, rows));
    console.log(`${file}: ${count(rows.length, 'row', 'rows')}`);
  }
}

/** Lists the problems of the texts an edit sets, or of every text without edits. */
function findProblems(save, edits) {
  const problems = [];
  const entries = [...nameEntries(save)].map(([id, target]) => ({ id, ...target }));
  const byKey = new Map(entries.map((e) => [`${e.table}\n${e.entry.key}`, e]));
  const texts = edits
    ? edits.map((edit) => ({ ...byKey.get(`${edit.table}\n${edit.key}`), texts: edit.texts }))
    : entries.map((e) => ({ ...e, texts: e.entry.texts }));
  for (const { id, entry, texts: byCode } of texts) {
    for (const [code, text] of Object.entries(byCode)) {
      if (text === '' || (edits && text === entry.texts[code])) continue;
      const found = checkText(entry.source, code, text);
      if (found.length > 0) problems.push(`${id} ${code}: ${found.join('; ')}`);
    }
  }
  return problems;
}

function printProblems(problems) {
  const shown = problems.slice(0, 50);
  for (const problem of shown) console.log(`  ${problem}`);
  if (problems.length > shown.length) console.log(`  and ${problems.length - shown.length} more`);
}

function check([name]) {
  const problems = findProblems(open(name));
  console.log(
    problems.length === 0
      ? 'No problems found.'
      : `${count(problems.length, 'text', 'texts')} to look at:`,
  );
  printProblems(problems);
}

const samePath = (a, b) => existsSync(b) && realpathSync(a) === realpathSync(b);

function apply([name, ...editFiles], options) {
  const save = open(name);
  const out = options.out;
  if (editFiles.length === 0)
    throw new SaveError('Say which edits to apply: CSV or JSON Lines files.');
  if (!options['dry-run']) {
    if (!out) throw new SaveError('Say where to write the new save with --out <file>.');
    if (samePath(name, out))
      throw new SaveError('The new save has to be a different file from the original.');
    if (existsSync(out) && !options.force) {
      throw new SaveError(
        `${out} already exists. Pick another name, or add --force to replace it.`,
      );
    }
  }

  const names = nameEntries(save);
  const edits = [];
  const unknown = [];
  let changedOriginals = 0;
  let malformedRows = 0;
  for (const file of editFiles) {
    const read = readEdits(file, readFile(file).toString('utf8'), save, names);
    edits.push(...read.edits);
    unknown.push(...read.unknown);
    changedOriginals += read.changedOriginals;
    malformedRows += read.malformedRows;
  }
  if (!options['set-needed']) for (const edit of edits) delete edit.needsTranslation;
  dropUnsupportedEmpties(save, edits);

  const result = writeTexts(save, edits, {
    allowEmpty: options['allow-empty'],
    onlyMissing: options['only-missing'],
  });
  const problems = findProblems(save, edits);
  const blocked = options.strict && problems.length > 0;
  const writes = result.changed > 0 && !options['dry-run'] && !blocked;
  if (writes) writeFileSync(out, result.file);

  const entries = count(result.changed, 'entry', 'entries');
  if (result.changed === 0) console.log('Nothing to change, so no file was written.');
  else if (blocked) console.log('Nothing was written, because of the problems below.');
  else if (writes) console.log(`${entries} changed, written to ${out}.`);
  else console.log(`${entries} would change. Nothing was written.`);

  if (result.keptExisting > 0)
    console.log(
      `${count(result.keptExisting, 'translation', 'translations')} already there, kept.`,
    );
  if (unknown.length > 0) {
    console.log(
      `${count(unknown.length, 'text is', 'texts are')} not in this save: ` +
        unknown
          .slice(0, 5)
          .map((key) => JSON.stringify(key.slice(0, 60)))
          .join(', ') +
        (unknown.length > 5 ? ', …' : ''),
    );
  }
  if (changedOriginals > 0) {
    console.log(
      `${count(changedOriginals, 'script text has', 'script texts have')} a different original in this save, left out.`,
    );
  }
  if (malformedRows > 0) {
    console.log(
      `${count(malformedRows, 'CSV row', 'CSV rows')} could not be read: a quote right before a comma or a line break splits the row.`,
    );
  }
  if (problems.length > 0) {
    console.log(`${count(problems.length, 'text', 'texts')} to look at:`);
    printProblems(problems);
  }
  if (blocked) process.exitCode = 1;
}

/** A CSV can have columns for languages the save doesn't use. Empty ones are not a mistake. */
function dropUnsupportedEmpties(save, edits) {
  for (const { table, texts } of edits) {
    for (const [code, text] of Object.entries(texts)) {
      if (text === '' && !save.tables[table].languages.includes(code)) delete texts[code];
    }
  }
}

const flag = { type: 'boolean' };
const value = { type: 'string' };
const COMMANDS = {
  info: { run: info, options: { json: flag } },
  list: {
    run: list,
    options: {
      missing: value,
      show: value,
      table: value,
      search: value,
      all: flag,
      limit: { ...value, default: '50' },
      from: { ...value, default: '0' },
    },
  },
  export: { run: exportCsv, options: { out: value } },
  apply: {
    run: apply,
    options: {
      out: value,
      'dry-run': flag,
      'only-missing': flag,
      'set-needed': flag,
      'allow-empty': flag,
      strict: flag,
      force: flag,
    },
  },
  check: { run: check, options: {} },
};

function main([name, ...args]) {
  if (!name || name === 'help' || name === '--help' || name === '-h') {
    console.log(HELP);
    return;
  }
  const command = COMMANDS[name];
  if (!command) throw new SaveError(`"${name}" is not a command. Run "node gil.mjs help".`);
  const { positionals, values } = parseArgs({
    args,
    options: command.options,
    allowPositionals: true,
  });
  command.run(positionals, values);
}

try {
  main(process.argv.slice(2));
} catch (error) {
  const expected = error instanceof SaveError || error.code?.startsWith('ERR_PARSE_ARGS');
  if (!expected) throw error;
  console.error(error.message);
  process.exitCode = 1;
}
