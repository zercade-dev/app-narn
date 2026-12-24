#!/usr/bin/env node
/**
 * Reads and writes the translatable text of a Miliastra Wonderland stage save (.gil).
 * Needs Node 20 or newer and nothing else. Run `node gil.mjs help` for the commands.
 */
import { existsSync, lstatSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { writeCsv } from './lib/csv.mjs';
import {
  KEY_HEADER,
  NEEDS_HEADER,
  SOURCE_HEADER,
  canNarnRead,
  checkText,
  nameEntries,
  readEdits,
  startOf,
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
      Writes <save>.main.csv and <save>.client.csv for NARN, in the format of the editor's own
      export. Texts that NARN can't read from such a file are left out and named.
      --all             name every text that was left out

  node gil.mjs apply <save> <edits...> --out <new save>
      Writes translations into a copy of the save. Edits are CSV files, or JSON Lines like
      {"id": "#1a2b3c4d", "es": "Hola"} with the ids that "list" prints. Every run starts from
      <save>, so name all the edits you want in the new file. When they have two texts for the
      same translation, the last one wins, so the last file wins. An empty text never beats a
      real one. Translations that are already in the save stay.
      The report names what was kept, replaced, erased or left out, changed "Need translation?"
      marks, translations with two texts in the edits, and texts to look at (see "check").
      --dry-run         only report
      --replace         use the texts of the edits also where the save has another translation
      --set-needed      also copy the "Need translation?" column of a CSV
      --allow-empty     let an empty text erase a translation. Erasing is replacing, so it
                        needs --replace too
      --strict          write nothing when there are texts to look at. Nothing else stops it,
                        for example texts that were kept or left out
      --all             name everything

  node gil.mjs check <save>
      Lists the texts to look at: translations that are too long, are only spaces, start with an
      apostrophe from NARN's export for spreadsheets, or don't have the same placeholders, tags,
      line breaks and control characters as the original. "apply" does this for the texts it
      changes, and also names those where a CSV doesn't show if one quote or two are meant.
      --all             name every text

No command replaces a file that is already there.
Reports of "export", "apply" and "check" show up to 20 lines of each list. --all shows every line.

Exit code 1 means that you have to decide or correct something:
  any command   it could not do its work. The message says why
  apply         nothing to change, a translation was kept because the save has another one,
                the edits have two texts for the same translation or TRUE and FALSE for the same
                mark, a text, row or column was left out, or there are texts to look at
  check         there are texts to look at
"export" ends with 0 also when it had to leave texts out.
`;

const NAME_BY_CODE = new Map(LANGUAGES.map(({ code, name }) => [code, name]));
const TABLES = ['stage', 'client'];

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** Shows control characters as text, so that a save from somebody else can't act on the terminal. */
const print = (line, to = console.log) =>
  to(line.replace(/\p{Cc}/gu, (c) => `\\u${c.codePointAt(0).toString(16).padStart(4, '0')}`));

const endsWithSlash = (name) => /[/\\]$/.test(name);

function readFile(name) {
  try {
    return readFileSync(name);
  } catch (error) {
    if (error.code === 'EISDIR') throw new SaveError(`${name} is a folder, not a file.`);
    if (['ENOENT', 'ENOTDIR'].includes(error.code)) {
      const bare = name.replace(/[/\\]+$/, '');
      throw new SaveError(
        bare !== name && existsSync(bare)
          ? `${bare} is a file, not a folder. Leave out the slash at the end.`
          : `${name} doesn't exist. Check the name.`,
      );
    }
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

const alreadyExists = (name, what = 'name') =>
  new SaveError(`${name} already exists. Pick another ${what}.`);

function assertFolder(name) {
  // Without a slash at the end, which would hide a file with this name.
  const folder = path.resolve(name);
  if (!existsSync(folder)) {
    throw new SaveError(`The folder ${name} doesn't exist. Create it first.`);
  }
  if (!statSync(folder).isDirectory()) {
    throw new SaveError(`${name} is a file, not a folder. Pick a folder.`);
  }
}

function assertFree(name, what) {
  if (lstatSync(name, { throwIfNoEntry: false })) throw alreadyExists(name, what);
}

/** Only ever creates a file, even if one with this name appeared a moment ago. */
function writeFile(name, content) {
  try {
    writeFileSync(name, content, { flag: 'wx' });
  } catch (error) {
    if (error.code === 'EEXIST') throw alreadyExists(name);
    // The file is new and incomplete then, for example because the disk is full.
    if (error.syscall === 'write') rmSync(name, { force: true });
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

const LIST_LINES = 20;

/** Prints a heading and one line for each item, or nothing when there are no items. */
function printList(heading, items, { all }) {
  if (items.length === 0) return;
  print(`${heading}:`);
  const shown = all ? items : items.slice(0, LIST_LINES);
  for (const item of shown) print(`  ${item}`);
  const left = items.length - shown.length;
  if (left > 0) print(`  and ${left} more. Add --all to see every one.`);
}

/** Returns a function that names a text, or a translation when there is a code. */
function namer(save) {
  const ids = new Map([...nameEntries(save)].map(([id, { entry }]) => [entry, id]));
  return ({ entry, code }) => `${ids.get(entry)} ${code ? `${code} ` : ''}${startOf(entry.source)}`;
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

function exportCsv([name], options) {
  const save = open(name);
  const { out } = options;
  if (!out) throw new SaveError('Say where to write the files with --out <folder>.');
  const base = path.basename(name).replace(/\.gil$/i, '');
  const files = TABLES.filter((kind) => save.tables[kind]).map((kind) => ({
    file: path.join(out, `${base}.${kind === 'client' ? 'client' : 'main'}.csv`),
    table: save.tables[kind],
  }));
  assertFolder(out);
  for (const { file } of files) assertFree(file, 'folder');
  const nameOf = namer(save);
  for (const { file, table } of files) {
    const entries = table.entries.filter((entry) => canNarnRead(table, entry));
    writeFile(file, toCsv(table, entries));
    print(`${file}: ${count(entries.length, 'row', 'rows')}`);
    const written = new Set(entries);
    const leftOut = table.entries.filter((entry) => !written.has(entry));
    const them = leftOut.length === 1 ? 'it' : 'them';
    printList(
      `${count(leftOut.length, 'text is', 'texts are')} not in this file, because NARN can't read ${them}. ` +
        `Translate ${them} in the save itself, with list and apply`,
      leftOut.map((entry) => nameOf({ entry })),
      options,
    );
  }
}

function toCsv(table, entries) {
  const isClient = table.kind === 'client';
  const first = isClient ? KEY_HEADER : SOURCE_HEADER;
  const headers = [
    first,
    NEEDS_HEADER,
    'English',
    ...table.languages.map((c) => NAME_BY_CODE.get(c)),
  ];
  const rows = entries.map((entry) => ({
    [first]: isClient ? entry.key : entry.sources.join(','),
    [NEEDS_HEADER]: entry.needsTranslation ? 'TRUE' : 'FALSE',
    English: entry.source,
    ...Object.fromEntries(table.languages.map((c) => [NAME_BY_CODE.get(c), entry.texts[c] ?? ''])),
  }));
  return writeCsv(headers, rows);
}

const UNSURE_QUOTES =
  'two quotes ("") were read as one, and the original has another number of quotes. ' +
  'To be sure, take it out of the CSV and write it in a JSON Lines file';

/** One line for each of these texts that needs a look. */
function findProblems(nameOf, changes) {
  return changes.flatMap(({ table, entry, texts, unsure }) =>
    Object.entries(texts).flatMap(([code, text]) => {
      const found = text === '' ? [] : checkText(table, entry.source, code, text);
      if (unsure?.has(code)) found.push(UNSURE_QUOTES);
      return found.length > 0 ? [`${nameOf({ entry, code })}: ${found.join('; ')}`] : [];
    }),
  );
}

const toLookAt = (problems) => `${count(problems.length, 'text', 'texts')} to look at`;

function check([name], options) {
  const save = open(name);
  const everything = TABLES.flatMap((table) =>
    (save.tables[table]?.entries ?? []).map((entry) => ({ table, entry, texts: entry.texts })),
  );
  const problems = findProblems(namer(save), everything);
  if (problems.length === 0) {
    print('No problems found.');
    return;
  }
  process.exitCode = 1;
  printList(toLookAt(problems), problems, options);
}

function readAllEdits(files, save, options) {
  const names = nameEntries(save);
  return files.map((file) => readEdits(file, readText(file), save, names, options));
}

function apply([name, ...editFiles], options) {
  const save = open(name);
  const { out, 'dry-run': dryRun } = options;
  if (editFiles.length === 0) {
    throw new SaveError('Say which edits to apply: CSV or JSON Lines files.');
  }
  if (!dryRun) {
    if (!out) throw new SaveError('Say where to write the new save with --out <file>.');
    // For "new/" this is "new", which is meant as a folder even if there is none.
    const folder = path.dirname(`${out}.`);
    const isNewFolder = endsWithSlash(out) && !existsSync(folder);
    if (isNewFolder || (existsSync(out) && statSync(out).isDirectory())) {
      throw new SaveError(`${out} is a folder. Add a name for the new file.`);
    }
    assertFolder(folder);
    assertFree(out);
  }

  const read = readAllEdits(editFiles, save, { withMarks: options['set-needed'] });
  const edits = read.flatMap((one) => one.edits);
  dropUnsupportedEmpties(save, edits);
  const result = writeTexts(save, edits, {
    allowEmpty: options['allow-empty'],
    replace: options.replace,
  });
  const nameOf = namer(save);
  const problems = findProblems(nameOf, result.changes);
  const blocked = options.strict && problems.length > 0;
  const changed = count(result.changes.length, 'entry', 'entries');
  if (result.changes.length === 0) {
    const reason = result.kept.length > 0 ? 'None of the new texts was used' : 'Nothing to change';
    print(`${reason}, so no file was written.`);
  } else if (blocked) {
    print('Nothing was written, because of the texts to look at.');
  } else if (dryRun) {
    print(`${changed} would change. Nothing was written.`);
  } else {
    writeFile(out, result.file);
    print(`${changed} changed, written to ${out}.`);
  }

  const toDecide = [...describeUndecided(read, result, nameOf), [toLookAt(problems), problems]];
  const done = describeDone(result, nameOf, !dryRun && !blocked);
  for (const [heading, items] of [...done, ...toDecide]) printList(heading, items, options);
  if (result.changes.length === 0 || toDecide.some(([, items]) => items.length > 0)) {
    process.exitCode = 1;
  }
}

const translations = (list) => count(list.length, 'translation', 'translations');
const was = (list) => (list.length === 1 ? 'was' : 'were');
const isErasing = ({ text }) => text === '';
const isReplacing = ({ text }) => text !== '';

/** Lists of what happened as asked, each one a heading and its lines. */
function describeDone({ replaced, changes }, nameOf, isWritten) {
  const happened = (list) => (isWritten ? was(list) : 'would be');
  const newTexts = replaced.filter(isReplacing);
  const erased = replaced.filter(isErasing);
  const marks = changes.filter(({ needsTranslation }) => needsTranslation !== undefined);
  return [
    [`${translations(newTexts)} ${happened(newTexts)} replaced`, newTexts.map(nameOf)],
    [`${translations(erased)} ${happened(erased)} erased`, erased.map(nameOf)],
    [
      `${count(marks.length, `"${NEEDS_HEADER}" mark`, `"${NEEDS_HEADER}" marks`)} ${happened(marks)} changed`,
      marks.map((one) => `${nameOf(one)}: now ${one.needsTranslation ? 'TRUE' : 'FALSE'}`),
    ],
  ];
}

/** Lists of what somebody has to decide or correct, each one a heading and its lines. */
function describeUndecided(read, { conflicts, kept, skippedEmpty }, nameOf) {
  const all = (kind) => read.flatMap((one) => one[kind]);
  const different = kept.filter(isReplacing);
  const notErased = kept.filter(isErasing);
  const unknown = all('unknown');
  const changedOriginals = all('changedOriginals');
  const incompleteRows = all('incompleteRows');
  const unclearRows = all('unclearRows');
  const unusedColumns = all('unusedColumns');
  return [
    [
      `The edits have two different texts for ${translations(conflicts)}. Only the last one counts`,
      conflicts.map(nameOf),
    ],
    [
      count(
        different.length,
        'translation in the save is different and was kept. Add --replace to use the new one instead',
        'translations in the save are different and were kept. Add --replace to use the new ones instead',
      ),
      different.map(nameOf),
    ],
    [
      count(
        notErased.length,
        'translation was kept, although the edits have an empty text for it. Add --replace to erase it',
        'translations were kept, although the edits have empty texts for them. Add --replace to erase them',
      ),
      notErased.map(nameOf),
    ],
    [
      `${count(unknown.length, 'text is', 'texts are')} not in this save and ${was(unknown)} left out. ` +
        'Use "list --all" to see the texts of the save',
      unknown.map(startOf),
    ],
    [
      `${count(changedOriginals.length, 'script text has', 'script texts have')} a different original in this save and ${was(changedOriginals)} left out. ` +
        'Translate the original that "list" shows',
      changedOriginals.map(nameOf),
    ],
    [
      `${count(skippedEmpty.length, 'empty text', 'empty texts')} ${was(skippedEmpty)} left out. ` +
        'Add --allow-empty and --replace to erase the translation that is there',
      skippedEmpty.map(nameOf),
    ],
    [
      `${count(incompleteRows.length, 'row has', 'rows have')} no original or no ID and ${was(incompleteRows)} left out`,
      incompleteRows,
    ],
    [
      `It isn't clear where the cells end in ${count(unclearRows.length, 'row, which was', 'rows or parts of rows, which were')} left out. ` +
        'Write these texts in a JSON Lines file instead',
      unclearRows,
    ],
    [
      count(
        unusedColumns.length,
        'column was not used, because its name is not a language',
        'columns were not used, because their names are not languages',
      ),
      unusedColumns,
    ],
  ];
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
  export: { run: exportCsv, options: { out: value, all: flag } },
  apply: {
    run: apply,
    options: {
      out: value,
      'dry-run': flag,
      replace: flag,
      'set-needed': flag,
      'allow-empty': flag,
      strict: flag,
      all: flag,
    },
  },
  check: { run: check, options: { all: flag } },
};

function readOptions(name, args) {
  const { options } = COMMANDS[name];
  try {
    return parseArgs({ args, options, allowPositionals: true });
  } catch (error) {
    if (!error.code?.startsWith('ERR_PARSE_ARGS')) throw error;
    const option = /'(-[^'\s=]*)/.exec(error.message)?.[1];
    throw new SaveError(
      error.code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION'
        ? `"${name}" doesn't have the option ${option}. Run "node gil.mjs help" to see the options.`
        : `The option ${option} is not written as it should be. Run "node gil.mjs help" to see how.`,
    );
  }
}

function main([name, ...args]) {
  if (!name || name === 'help' || name === '--help' || name === '-h') {
    console.log(HELP);
    return;
  }
  if (!Object.hasOwn(COMMANDS, name)) {
    throw new SaveError(`"${name}" is not a command. Run "node gil.mjs help".`);
  }
  const { positionals, values } = readOptions(name, args);
  if ([...positionals, values.out ?? ''].some((file) => /\.gia$/i.test(file))) {
    throw new SaveError(
      "This tool can't read .gia files. If the texts are part of a stage, use the save of that stage.",
    );
  }
  // PowerShell turns es,fr into two words.
  if (name !== 'apply' && positionals.length > 1) {
    throw new SaveError(
      `"${positionals[1]}" is one word too many. Put lists and names with spaces in quotes.`,
    );
  }
  COMMANDS[name].run(positionals, values);
}

try {
  main(process.argv.slice(2));
} catch (error) {
  if (!(error instanceof SaveError) && error.syscall === undefined) throw error;
  print(error.message, console.error);
  process.exitCode = 1;
}
