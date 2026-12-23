/**
 * The field encoding used inside a save: a run of fields, each one a number and a type
 * followed by a value. Values this tool doesn't need stay as the original bytes.
 */

/** Reads one variable-length number. Exact up to 2^53; larger values are never used here. */
export function readVarint(bytes, start, end) {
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

export function writeVarint(value) {
  const out = [];
  let rest = value;
  while (rest > 0x7f) {
    out.push((rest % 0x80) | 0x80);
    rest = Math.floor(rest / 0x80);
  }
  out.push(rest);
  return Uint8Array.from(out);
}

/**
 * Splits a run of bytes into its fields. `raw` is the whole field, `body` the content of a
 * length-prefixed field (type 2) and `value` the number of a plain one (type 0).
 */
export function readFields(bytes) {
  const fields = [];
  let at = 0;
  while (at < bytes.length) {
    const start = at;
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
    fields.push({ number, type, value, body, raw: bytes.subarray(start, at) });
  }
  return fields;
}

export function numberField(number, value) {
  return joinBytes([writeVarint(number * 8), writeVarint(value)]);
}

export function bodyField(number, body) {
  return joinBytes([writeVarint(number * 8 + 2), writeVarint(body.length), body]);
}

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

export function joinBytes(parts) {
  let length = 0;
  for (const part of parts) length += part.length;
  const out = new Uint8Array(length);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

export function sameBytes(a, b) {
  return a.length === b.length && Buffer.compare(a, b) === 0;
}
