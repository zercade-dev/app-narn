/**
 * Most cells of the distance table worked out exactly. Past it the ratio is
 * an upper bound instead, so the cost of a comparison stays bounded whatever
 * the length of the texts it is given.
 */
export const EDIT_RATIO_MAX_CELLS = 1_000_000;

/**
 * Share of a text that was edited: the Levenshtein distance between `a` and
 * `b`, counted in Unicode code points so an emoji or an astral character is
 * one edit rather than two, divided by the longer text's length. 0 means
 * identical (two empty texts included), 1 means nothing was kept.
 *
 * The shared start and end are set aside first, since they cost no edit.
 * When what is left would need more than {@link EDIT_RATIO_MAX_CELLS} cells,
 * the longer of the two remainders stands in for the distance: never below
 * the true one, so a large rewrite is never missed.
 */
export function editRatio(a: string, b: string): number {
  const left = Array.from(String(a));
  const right = Array.from(String(b));
  const longer = Math.max(left.length, right.length);
  if (longer === 0) return 0;

  let start = 0;
  while (start < left.length && start < right.length && left[start] === right[start]) start++;
  let leftEnd = left.length;
  let rightEnd = right.length;
  while (leftEnd > start && rightEnd > start && left[leftEnd - 1] === right[rightEnd - 1]) {
    leftEnd--;
    rightEnd--;
  }
  const rows = leftEnd - start;
  const cols = rightEnd - start;
  if (rows === 0 || cols === 0) return Math.max(rows, cols) / longer;
  if (rows * cols > EDIT_RATIO_MAX_CELLS) return Math.max(rows, cols) / longer;

  // Two rows of the distance table are enough: row i only reads row i - 1.
  let previous = Array.from({ length: cols + 1 }, (_, j) => j);
  let current = new Array<number>(cols + 1);
  for (let i = 1; i <= rows; i++) {
    current[0] = i;
    const char = left[start + i - 1];
    for (let j = 1; j <= cols; j++) {
      const substitution = previous[j - 1] + (char === right[start + j - 1] ? 0 : 1);
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, substitution);
    }
    [previous, current] = [current, previous];
  }
  return previous[cols] / longer;
}
