#!/usr/bin/env node
/**
 * Reads and writes the translatable text of a Miliastra Wonderland stage save (.gil).
 * Needs Node 20 or newer and nothing else. Run `node gil.mjs help` for the commands.
 */
import { existsSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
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
import { LANGUAGES, SaveError, assertSupported, openSave, writeTexts } from './lib/save.mjs';

const HELP = `Reads and writes the translatable text of a stage save (.gil).

  node gil.mjs info <save>
      What the save holds: languages, how many texts, and how many are missing.
      --json            the same as JSON

  node gil.mjs list <save>
      Texts marked as needing translation, one JSON object per line.
      --missing "es,fr" only those without a Spanish or a French text; one of the two that
                        is there already is shown, so you can leave it out
      --show "es,fr"    add these languages to each line
      --table stage     only stage text; "client" for Script Text Variables
      --search word     only texts that contain this word
      --all             also texts marked as not needing translation
      --limit 50        how many lines (default 50)
      --from 50         where to start

  node gil.mjs export <save> --out <folder>
      Writes <save>.main.csv and <save>.client.csv, the same files the editor exports.
      --force           replace the files if they exist

  node gil.mjs apply <save> <edits...> --out <new save>
      Writes translations into a copy of the save. Edits are CSV files, or JSON Lines like
      {"id": "#1a2b3c4d", "es": "Hola"} with the ids that "list" prints. Every run starts from
      <save>, so name all the edits you want in the new file.
      --dry-run         only report
      --only-missing    keep translations that already exist
      --set-needed      also copy the "Need translation?" column of a CSV
      --allow-empty     let an empty text erase a translation
      --strict          write nothing when a text has a problem
      --force           replace the new file if it exists

  node gil.mjs check <save>
      Lists texts that are too long or lost a placeholder, a tag or a line break.
      --limit 50        how many (default 50)
      --from 50         where to start

"apply" and "check" end with exit code 1 when something was left out or needs a look.
`;

const NAME_BY_CODE = new Map(LANGUAGES.map(({ code, name }) => [code, name]));
const TABLES = ['stage', 'client'];

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** Shows control characters as text, so that a save from somebody else can't act on the terminal. */
const print = (line, to = console.log) =>
  to(line.replace(/\p{Cc}/gu, (c) => `\\u${c.codePointAt(0).toString(16).padStart(4, '0')}`));

function readFile(name) {
  try {
    return readFileSync(name);
  } catch (error) {
    throw new SaveError(`${name} could not be read (${error.code ?? error.message}).`);
  }
}

function readText(name) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(readFile(name));
  } catch (error) {
    if (error instanceof SaveError) throw error;
    throw new SaveError(`${name} is not UTF-8. Save it as UTF-8 and try again.`);
  }
}

function assertFree(name, force) {
  if (existsSync(name) && !force) {
    throw new SaveError(`${name} already exists. Pick another name, or add --force to replace it.`);
  }
}

/** Writes next to the file first, so a full disk can't cost the one that was there before. */
function writeFile(name, content) {
  const draft = `${name}.${process.pid}.tmp`;
  try {
    writeFileSync(draft, content, { flag: 'wx' });
    renameSync(draft, name);
  } catch (error) {
    rmSync(draft, { force: true });
    throw new SaveError(`${name} could not be written (${error.code ?? error.message}).`);
  }
}

function open(name) {
  if (!name) throw new SaveError('Say which save to use.');
  return openSave(readFile(name));
}

function languageList(save, value = '') {
  const codes = value
    .split(',')
    .map((code) => code.trim())
    .filter(Boolean);
  for (const code of codes) assertSupported(save.tables.stage ?? save.tables.client, code);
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
  const missing = languageList(save, options.missing);
  const show = languageList(save, options.show);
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
  printPage(found, options, ([id, { entry }]) => {
    const there = missing.filter((code) => entry.texts[code]);
    const texts = [...there, ...show].map((code) => [code, entry.texts[code] ?? '']);
    return JSON.stringify({ id, text: entry.source, ...Object.fromEntries(texts) });
  });
}

/** Prints as many lines as asked for, and how to get the others. */
function printPage(all, options, describe) {
  const limit = wholeNumber(options.limit, 'limit');
  const from = wholeNumber(options.from, 'from');
  const page = all.slice(from, from + limit);
  for (const one of page) print(describe(one));
  const next = from + page.length;
  const more = next < all.length ? ` Continue with --from ${next}.` : '';
  print(`${page.length} of ${all.length} listed.${more}`, console.error);
}

function exportCsv([name], { out, force }) {
  const save = open(name);
  if (!out) throw new SaveError('Say where to write the files with --out <folder>.');
  const base = path.basename(name).replace(/\.gi[la]$/i, '');
  const files = TABLES.filter((kind) => save.tables[kind]).map((kind) => ({
    file: path.join(out, `${base}.${kind === 'client' ? 'client' : 'main'}.csv`),
    table: save.tables[kind],
  }));
  for (const { file } of files) assertFree(file, force);
  for (const { file, table } of files) {
    const isClient = table.kind === 'client';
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
    writeFile(file, writeCsv(headers, rows));
    print(`${file}: ${count(rows.length, 'row', 'rows')}`);
  }
}

/** One line for each of these texts that needs a look. */
function findProblems(save, changes) {
  const ids = new Map([...nameEntries(save)].map(([id, { entry }]) => [entry, id]));
  return changes.flatMap(({ table, entry, texts }) =>
    Object.entries(texts).flatMap(([code, text]) => {
      const found = text === '' ? [] : checkText(table, entry.source, code, text);
      return found.length > 0 ? [`  ${ids.get(entry)} ${code}: ${found.join('; ')}`] : [];
    }),
  );
}

const toLookAt = (problems) => `${count(problems.length, 'text', 'texts')} to look at:`;

function check([name], options) {
  const save = open(name);
  const everything = TABLES.flatMap((table) =>
    (save.tables[table]?.entries ?? []).map((entry) => ({ table, entry, texts: entry.texts })),
  );
  const problems = findProblems(save, everything);
  if (problems.length === 0) {
    print('No problems found.');
    return;
  }
  process.exitCode = 1;
  print(toLookAt(problems));
  printPage(problems, options, (problem) => problem);
}

/** Also true for a second name of the same file, like a link or another spelling. */
function isSameFile(a, b) {
  const [first, second] = [a, b].map((name) =>
    statSync(name, { bigint: true, throwIfNoEntry: false }),
  );
  return Boolean(first && second) && first.dev === second.dev && first.ino === second.ino;
}

function readAllEdits(files, save, options) {
  const names = nameEntries(save);
  return files.map((file) => ({ file, ...readEdits(file, readText(file), save, names, options) }));
}

function apply([name, ...editFiles], options) {
  const save = open(name);
  const { out, 'dry-run': dryRun } = options;
  if (editFiles.length === 0) {
    throw new SaveError('Say which edits to apply: CSV or JSON Lines files.');
  }
  if (!dryRun) {
    if (!out) throw new SaveError('Say where to write the new save with --out <file>.');
    if (isSameFile(name, out)) {
      throw new SaveError('The new save has to be a different file from the original.');
    }
    assertFree(out, options.force);
  }

  const read = readAllEdits(editFiles, save, { withMarks: options['set-needed'] });
  const edits = read.flatMap((one) => one.edits);
  dropUnsupportedEmpties(save, edits);
  const result = writeTexts(save, edits, {
    allowEmpty: options['allow-empty'],
    onlyMissing: options['only-missing'],
  });
  const problems = findProblems(save, result.changes);
  const blocked = options.strict && problems.length > 0;
  const changed = count(result.changes.length, 'entry', 'entries');
  if (result.changes.length === 0) {
    print('Nothing to change, so no file was written.');
    if (!dryRun && existsSync(out)) print(`${out} is still the file that was there before.`);
  } else if (blocked) {
    print('Nothing was written, because of the texts to look at.');
  } else if (dryRun) {
    print(`${changed} would change. Nothing was written.`);
  } else {
    writeFile(out, result.file);
    print(`${changed} changed, written to ${out}.`);
  }

  const leftOut = describeLeftOut(read, result);
  const { replaced, keptExisting: kept } = result;
  if (replaced + kept > 0) {
    print(`Translations that were already there: ${replaced} replaced, ${kept} kept.`);
  }
  for (const line of leftOut) print(line);
  if (problems.length > 0) print(toLookAt(problems));
  for (const problem of problems) print(problem);
  if (result.changes.length === 0 || leftOut.length > 0 || problems.length > 0) {
    process.exitCode = 1;
  }
}

/** The first few of a list, for a line that has to stay readable. */
const some = (list) => list.slice(0, 5).join(', ') + (list.length > 5 ? ', …' : '');

/** One line for every kind of edit that could not be used. */
function describeLeftOut(read, { skippedEmpty }) {
  const lines = [];
  const unknown = read.flatMap((one) => one.unknown);
  if (unknown.length > 0) {
    const names = some(unknown.map((key) => JSON.stringify(key.slice(0, 60))));
    lines.push(`${count(unknown.length, 'text is', 'texts are')} not in this save: ${names}`);
  }
  const changedOriginals = read.reduce((sum, one) => sum + one.changedOriginals, 0);
  if (changedOriginals > 0) {
    lines.push(
      `${count(changedOriginals, 'script text has', 'script texts have')} a different original in this save, left out.`,
    );
  }
  if (skippedEmpty > 0) {
    lines.push(
      `${count(skippedEmpty, 'empty text', 'empty texts')} left out. Add --allow-empty to erase the translation that is there.`,
    );
  }
  for (const { file, unclearRows, unused } of read) {
    if (unclearRows.length > 0) {
      lines.push(
        `${file}: it isn't clear where the cells end in ${count(unclearRows.length, 'row', 'rows')}, left out: ${some(unclearRows)}`,
      );
    }
    if (unused.length > 0) lines.push(`${file}: no language for the column ${some(unused)}`);
  }
  return lines;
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
const PAGE = { limit: { ...value, default: '50' }, from: { ...value, default: '0' } };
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
      ...PAGE,
    },
  },
  export: { run: exportCsv, options: { out: value, force: flag } },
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
  check: { run: check, options: PAGE },
};

function main([name, ...args]) {
  if (!name || name === 'help' || name === '--help' || name === '-h') {
    console.log(HELP);
    return;
  }
  if (!Object.hasOwn(COMMANDS, name)) {
    throw new SaveError(`"${name}" is not a command. Run "node gil.mjs help".`);
  }
  const command = COMMANDS[name];
  const { positionals, values } = parseArgs({
    args,
    options: command.options,
    allowPositionals: true,
  });
  // PowerShell turns es,fr into two words.
  if (name !== 'apply' && positionals.length > 1) {
    throw new SaveError(
      `"${positionals[1]}" is one word too many. Put lists and names with spaces in quotes.`,
    );
  }
  command.run(positionals, values);
}

try {
  main(process.argv.slice(2));
} catch (error) {
  const isMistake = error instanceof SaveError || error.code?.startsWith('ERR_PARSE_ARGS');
  const expected = isMistake || error.syscall !== undefined;
  if (!expected) throw error;
  print(error.message, console.error);
  process.exitCode = 1;
}
