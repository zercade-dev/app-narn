/**
 * Runtime placeholders found in client script text: named `{player}` slots and
 * printf-style `%s`/`%d` tokens that the game substitutes at runtime. `%%` is a
 * literal percent and is matched only so it is consumed, never treated as a token.
 * A letter right after a printf token means ordinary text, not a slot: "50%faster"
 * or Turkish "%50si" must not be read as `%f` or `%50s`.
 * The width starts with 1 to 9, because leading zeros are flags already. If both could take
 * them, a very long run of zeros would block the server for minutes.
 */
export const RUNTIME_PLACEHOLDER_SOURCE = String.raw`\{[A-Za-z_][A-Za-z0-9_.]*\}|%%|%[-+0#]*(?:[1-9]\d*)?(?:\.\d+)?[sdfgxXq](?![A-Za-z])`;

/** Every runtime placeholder in `text`, in order, excluding the `%%` literal. */
export function extractRuntimePlaceholders(text: string): string[] {
  const re = new RegExp(RUNTIME_PLACEHOLDER_SOURCE, 'g');
  const out: string[] = [];
  for (let m = re.exec(text); m !== null; m = re.exec(text)) {
    if (m[0] !== '%%') out.push(m[0]);
  }
  return out;
}

/** True for a printf-style token (`%s`, `%05d`), false for `%%` and `{name}`. */
export function isPrintfPlaceholder(token: string): boolean {
  return token.startsWith('%') && token !== '%%';
}
