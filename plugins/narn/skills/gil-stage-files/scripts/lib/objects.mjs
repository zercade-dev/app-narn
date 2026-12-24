/**
 * Finds the texts in the objects of a stage: prefabs, entities, node graphs, items and shops.
 *
 * ../../references/save-format.md lists the places and how they were learned. An object is
 * recognised by what it is made of and not by where it is, because nobody knows how an exported
 * asset nests its objects.
 */
import { attempt, listOf, numberIn, readFields, readText } from './wire.mjs';

/** The numbers a save uses for the "Source" of a text. */
const NODE_GRAPH = 1;
const TAB = 3;
const NAMEPLATE = 4;
const TEXT_BUBBLE = 5;
const MAP_MARKER = 6;
const SHOP = 7;
const CUSTOM_VARIABLE = 8;
const ITEM = 16;

/** Parts of objects by their type: where they keep a text, and the source of it. */
const PARTS = new Map([
  [17, { path: [27, 2, 2], source: TAB }],
  [27, { path: [38, 501, 512, 502, 504, 501], source: NAMEPLATE }],
  [28, { path: [39, 501, 509, 503, 501], source: TEXT_BUBBLE }],
  [32, { path: [43, 501, 504], source: MAP_MARKER }],
  [35, { path: [46, 1, 501], source: SHOP }],
  [39, { path: [49, 1, 1, 501], source: ITEM }],
  [43, { path: [51, 1, 501, 501], source: ITEM }],
  [46, { path: [56, 1, 2, 1, 5], source: ITEM }],
  [48, { path: [58, 1, 9, 2], source: SHOP }],
]);

/** Parts whose texts are the values of variables, by their type. */
const PARTS_WITH_VALUES = new Map([
  [1, { path: [11, 1, 4], source: CUSTOM_VARIABLE }],
  // The values an object gives to the variables of its node graphs.
  [3, { path: [13, 1, 2, 4], source: NODE_GRAPH }],
]);
/** Presets keep their name where other objects have their custom variables. */
const PRESET_PART = 1;
const PRESET_NAME = [11, 1];
/** Presets whose names players see. The names of skills, statuses and others are for the editor. */
const PRESETS_WITH_NAMES = new Set([9, 10, 14, 15]);

/** The fields of a value that hold texts, and those that hold more values. */
const IN_VARIABLES = { texts: [16, 21], values: [35, 36, 37] };
const IN_GRAPHS = { texts: [105], values: [108, 109, 110, 111, 112] };
/** The other kind, 5, says which signal a node sends or waits for. */
const INPUT = 3;

/** The fields of a message, or none when these bytes are something else. */
const readIfFields = (bytes) => attempt(() => readFields(bytes)) ?? [];

const bodies = (fields, number) => listOf(fields, number).map((f) => f.body);
const follow = (fields, [first, ...rest]) =>
  rest.reduce(
    (found, number) => found.flatMap((body) => bodies(readIfFields(body), number)),
    bodies(fields, first),
  );

/** Goes through messages and what is in them, in the order of the file and at any depth. */
function* walk(start, inside) {
  const waiting = [...start].reverse();
  while (waiting.length > 0) {
    const fields = readIfFields(waiting.pop());
    yield fields;
    // One by one, because a call can't take hundreds of thousands of them.
    for (const body of inside(fields).reverse()) waiting.push(body);
  }
}

/** The texts of values. A value is a text, or a list, struct or dictionary of other values. */
function* readValues(values, { texts, values: holders }) {
  const inside = (fields) =>
    holders
      .flatMap((number) => bodies(fields, number))
      .flatMap((body) => readIfFields(body).filter((f) => f.type === 2))
      .map((f) => f.body);
  for (const fields of walk(values, inside)) {
    for (const number of texts) yield* follow(fields, [number, 1]);
  }
}

/** The texts that belong to this message itself, each with its source. */
function* readObject(fields) {
  const type = numberIn(fields, 1);
  const part = PARTS.get(type);
  if (part) for (const text of follow(fields, part.path)) yield [part.source, text];

  const withValues = PARTS_WITH_VALUES.get(type);
  if (withValues) {
    for (const text of readValues(follow(fields, withValues.path), IN_VARIABLES)) {
      yield [withValues.source, text];
    }
  }

  if (PRESETS_WITH_NAMES.has(numberIn(fields, 2))) {
    const parts = bodies(fields, 4).map(readIfFields);
    const named = parts.filter((one) => numberIn(one, 1) === PRESET_PART);
    for (const text of named.flatMap((one) => follow(one, PRESET_NAME))) yield [ITEM, text];
  }

  // A node has its inputs in field 4, a graph its variables in field 6.
  const inputs = bodies(fields, 4)
    .map(readIfFields)
    .filter((pin) => bodies(pin, 1).some((kind) => numberIn(readIfFields(kind), 1) === INPUT))
    .flatMap((pin) => bodies(pin, 3));
  for (const text of readValues([...inputs, ...follow(fields, [6, 4])], IN_GRAPHS)) {
    yield [NODE_GRAPH, text];
  }
}

/** Every text once, with the numbers of its sources in the order the editor uses. */
export function findTexts(payload) {
  const found = new Map();
  const inside = (fields) => fields.filter((f) => f.type === 2).map((f) => f.body);
  for (const fields of walk([payload], inside)) {
    for (const [source, bytes] of readObject(fields)) {
      const text = attempt(() => readText(bytes));
      if (!text) continue;
      if (!found.has(text)) found.set(text, new Set());
      found.get(text).add(source);
    }
  }
  return [...found].map(([text, sources]) => ({
    text,
    sources: [...sources].sort((a, b) => a - b),
  }));
}
