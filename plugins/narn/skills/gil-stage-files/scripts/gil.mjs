#!/usr/bin/env node
/**
 * Reads the translatable text of a Miliastra Wonderland stage save (.gil) or an exported asset
 * (.gia). It never writes such a file: the only ones it creates are CSV files.
 * Needs Node 20 or newer and nothing else. Run `node gil.mjs help` for the commands.
 */
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { toCsv } from './lib/csv.mjs';
import { SaveError, assertSupported, openAsset, openSave } from './lib/save.mjs';
import { canNarnRead, checkText, nameEntries, startOf } from './lib/texts.mjs';

const HELP = `Reads the translatable text of a stage save (.gil) or an exported asset (.gia). It never changes
these files.

  node gil.mjs info <file>
      What the file holds: languages, how many texts, and how many are missing.
      --json            the same as JSON

  node gil.mjs list <file>
      Texts marked as needing translation, one JSON object per line.
      --missing "es,fr" only those without a Spanish or a French text. If one of the two is
                        there, the line shows it
      --show "es,fr"    add these translations to each line
      --table stage     only stage text; "client" for Script Text Variables
      --search word     only texts that contain this word
      --all             also texts marked as not needing translation
      --limit 50        how many lines (default 50)
      --from 50         where to start

  node gil.mjs export <file> --out <folder>
      Writes <name>.main.csv and <name>.client.csv, in the format of the editor's own export.
      NARN can import them, and the editor can import them again with translations. Texts that
      NARN can't read from such a file are left out and named. Files that are already there are
      never replaced.
      --all             name every text that was left out

  node gil.mjs check <file>
      Lists the texts to look at: translations that are too long, are only spaces, start with an
      apostrophe from NARN's export for spreadsheets, or don't have the same placeholders, tags,
      line breaks and control characters as the original.
      --all             name every text

Nobody has tried this with a real asset yet, so compare a few of the texts with the asset first.
"info" shows whether an asset has translations of its own. If it doesn't:
  list          adds "from", which says where a text is. That helps to tell names in the logic
                of a stage from texts that players see
  export        marks all texts as needing translation
  check         has nothing to check

Reports of "export" and "check" show up to 20 lines of each list. --all shows every line.

Exit code 1 means that a command could not do its work, and the message says why, or that "check"
found texts to look at. "export" ends with 0 also when it had to leave texts out.
`;

const isAsset = (name) => /\.gia$/i.test(name);

const TABLES = ['stage', 'client'];

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** Shows control characters as text, so that a save from somebody else can't act on the terminal. */
const print = (line, to = console.log) =>
  to(line.replace(/\p{Cc}/gu, (c) => `\\u${c.codePointAt(0).toString(16).padStart(4, '0')}`));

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

const alreadyExists = (name) => new SaveError(`${name} already exists. Pick another folder.`);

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

function assertFree(name) {
  if (existsSync(name)) throw alreadyExists(name);
}

/** Only ever creates a file. A link to a file that doesn't exist is in the way, too. */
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
  if (!name) throw new SaveError('Say which file to read.');
  return (isAsset(name) ? openAsset : openSave)(readFile(name));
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

/** What an asset without translations holds: how many texts, and where they are. */
function describeAsset({ tables }, { json }) {
  const { entries } = tables.stage;
  const sources = {};
  for (const source of entries.flatMap((entry) => entry.sources)) {
    sources[source] = (sources[source] ?? 0) + 1;
  }
  if (json) {
    console.log(JSON.stringify({ texts: entries.length, sources, holdsTranslations: false }));
  } else if (entries.length === 0) {
    console.log('No texts found in this asset.');
  } else {
    const places = Object.entries(sources)
      .sort(([, a], [, b]) => b - a)
      .map(([source, n]) => `${source}: ${n}`);
    console.log(`${count(entries.length, 'text', 'texts')}. ${places.join(', ')}.`);
    console.log(
      'No translations found in this asset. They belong in the save of a stage that has the asset in it.',
    );
  }
}

function info([name], { json }) {
  const save = open(name);
  if (!save.holdsTranslations) {
    describeAsset(save, { json });
    return;
  }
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
  const found = nameEntries(save).filter(
    ({ id, table, entry }) =>
      (!options.table || table === options.table) &&
      (options.all || entry.needsTranslation) &&
      (missing.length === 0 || missing.some((code) => !entry.texts[code])) &&
      (!word ||
        [id, entry.source, ...Object.values(entry.texts)].some((t) =>
          t.toLowerCase().includes(word),
        )),
  );
  printPage(found, options, ({ id, entry }) => {
    const codes = [...missing.filter((code) => entry.texts[code]), ...show];
    const translations = Object.fromEntries(codes.map((code) => [code, entry.texts[code] ?? '']));
    return JSON.stringify({
      id,
      text: entry.source,
      // An asset doesn't say which texts need a translation. Where a text is helps to tell.
      ...(!save.holdsTranslations && { from: entry.sources.join(', ') }),
      ...(codes.length > 0 && { translations }),
    });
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
  const base = path.basename(name).replace(/\.gi[la]$/i, '');
  const files = TABLES.filter((kind) => save.tables[kind]).map((kind) => ({
    file: path.join(out, `${base}.${kind === 'client' ? 'client' : 'main'}.csv`),
    table: save.tables[kind],
  }));
  assertFolder(out);
  for (const { file } of files) assertFree(file);
  const ids = new Map(nameEntries(save).map(({ id, entry }) => [entry, id]));
  for (const { file, table } of files) {
    const entries = table.entries.filter((entry) => canNarnRead(table, entry));
    writeFile(file, toCsv(table, entries));
    print(`${file}: ${count(entries.length, 'row', 'rows')}`);
    const written = new Set(entries);
    const leftOut = table.entries.filter((entry) => !written.has(entry));
    const them = leftOut.length === 1 ? 'it' : 'them';
    printList(
      `${count(leftOut.length, 'text is', 'texts are')} not in this file, because NARN can't read ${them}. ` +
        `Translate ${them} in the editor`,
      leftOut.map((entry) => `${ids.get(entry)} ${startOf(entry.source)}`),
      options,
    );
  }
}

function check([name], options) {
  const save = open(name);
  if (!save.holdsTranslations) {
    throw new SaveError('No translations found in this asset, so there is nothing to check.');
  }
  const problems = nameEntries(save).flatMap(({ id, table, entry }) =>
    save.tables[table].languages.flatMap((code) => {
      const text = entry.texts[code] ?? '';
      const found = text === '' ? [] : checkText(table, entry.source, code, text);
      return found.length > 0
        ? [`${id} ${code} ${startOf(entry.source)}: ${found.join('; ')}`]
        : [];
    }),
  );
  if (problems.length === 0) {
    print('No problems found.');
    return;
  }
  process.exitCode = 1;
  printList(`${count(problems.length, 'text', 'texts')} to look at`, problems, options);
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
  // PowerShell turns es,fr into two words.
  if (positionals.length > 1) {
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
