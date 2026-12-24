/**
 * Reads the field encoding used inside a save: a run of fields, each one a number and a type
 * followed by a value. Values this tool doesn't need are skipped.
 */

const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/** Reads the bytes as text, and throws when they are something else. */
export const readText = (bytes) => decoder.decode(bytes);

/** What `read` returns, or undefined when it throws because the bytes are something else. */
export function attempt(read) {
  try {
    return read();
  } catch {
    return undefined;
  }
}

/** Reads one variable-length number. Exact up to 2^53; larger values are never used here. */
function readVarint(bytes, start, end) {
  let value = 0;
  let scale = 1;
  for (let i = start; i < end && i < start + 10; i++) {
    const byte = bytes[i];
    value += (byte & 0x7f) * scale;
    if (byte < 0x80) return { value, next: i + 1 };
    scale *= 0x80;
  }
  throw new Error('a number runs past the end of its field');
}

/**
 * Splits a run of bytes into its fields. `body` is the content of a length-prefixed field
 * (type 2) and `value` the number of a plain one (type 0).
 */
export function readFields(bytes) {
  const fields = [];
  let at = 0;
  while (at < bytes.length) {
    const tag = readVarint(bytes, at, bytes.length);
    const number = Math.floor(tag.value / 8);
    const type = tag.value % 8;
    if (number === 0) throw new Error('a field has no number');
    at = tag.next;
    let body;
    let value;
    if (type === 0) {
      ({ value, next: at } = readVarint(bytes, at, bytes.length));
    } else if (type === 1) {
      at += 8;
    } else if (type === 5) {
      at += 4;
    } else if (type === 2) {
      const length = readVarint(bytes, at, bytes.length);
      body = bytes.subarray(length.next, length.next + length.value);
      at = length.next + length.value;
    } else {
      throw new Error(`a field has the unknown type ${type}`);
    }
    if (at > bytes.length) throw new Error('a field runs past the end of the data');
    fields.push({ number, type, value, body });
  }
  return fields;
}

/** The fields with this number that hold bytes: a text, a message or a list of numbers. */
export const listOf = (fields, number) => fields.filter((f) => f.number === number && f.type === 2);
/** The plain number in the field with this number. */
export const numberIn = (fields, number) =>
  fields.find((f) => f.number === number && f.type === 0)?.value;

export function readPackedNumbers(bytes) {
  const out = [];
  let at = 0;
  while (at < bytes.length) {
    const { value, next } = readVarint(bytes, at, bytes.length);
    out.push(value);
    at = next;
  }
  return out;
}
