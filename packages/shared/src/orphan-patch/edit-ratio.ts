/**
 * Share of a text that was edited: the Levenshtein distance between `a` and
 * `b`, counted in Unicode code points so an emoji or an astral character is
 * one edit rather than two, divided by the longer text's length. 0 means
 * identical (two empty texts included), 1 means nothing was kept.
 */
export function editRatio(a: string, b: string): number {
  const left = Array.from(a);
  const right = Array.from(b);
  const longer = Math.max(left.length, right.length);
  if (longer === 0) return 0;

  // Two rows of the distance table are enough: row i only reads row i - 1.
  let previous = Array.from({ length: right.length + 1 }, (_, j) => j);
  let current = new Array<number>(right.length + 1);
  for (let i = 1; i <= left.length; i++) {
    current[0] = i;
    for (let j = 1; j <= right.length; j++) {
      const substitution = previous[j - 1] + (left[i - 1] === right[j - 1] ? 0 : 1);
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, substitution);
    }
    [previous, current] = [current, previous];
  }
  return previous[right.length] / longer;
}
