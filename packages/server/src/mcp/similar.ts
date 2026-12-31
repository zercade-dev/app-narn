import { tokenize, type StringEntry } from '@zercade-dev/narn-shared';
import { takeTurns } from '../utils/take-turns.js';

/** Scripts that write words without spaces between them. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;

/** The words of a text without its markup, or pairs of characters where words aren't separated. */
function piecesOf(text: string): Set<string> {
  const pieces = new Set<string>();
  for (const word of tokenize(text)) {
    if (word.length < 3 || !UNSPACED.test(word)) pieces.add(word);
    else for (let i = 0; i + 2 <= word.length; i++) pieces.add(word.slice(i, i + 2));
  }
  return pieces;
}

interface Candidate {
  entry: StringEntry;
  pieces: Set<string>;
}

/** Which entries use a word, for every word of their sources. */
async function indexByPiece(entries: readonly StringEntry[]): Promise<Map<string, Candidate[]>> {
  const users = new Map<string, Candidate[]>();
  const letOthers = takeTurns();
  for (const entry of entries) {
    await letOthers();
    const candidate = { entry, pieces: piecesOf(entry.sourceText) };
    for (const piece of candidate.pieces) {
      const others = users.get(piece);
      if (others) others.push(candidate);
      else users.set(piece, [candidate]);
    }
  }
  return users;
}

/** The share of common words from which two texts count as nearly the same. */
const NEARLY = 2 / 3;

/**
 * Finds the entry among `candidates` whose source is nearly the same as
 * another. Used to bring back the translation of a string whose source was
 * edited a little.
 */
export async function nearlySame(
  candidates: readonly StringEntry[],
): Promise<(source: string) => StringEntry | undefined> {
  const users = await indexByPiece(candidates);
  const usesOf = (piece: string) => users.get(piece)?.length ?? 0;
  return (source) => {
    const pieces = piecesOf(source);
    // Two texts can only share enough words if they share one of these, so
    // nobody has to compare every text with every other.
    const rarest = [...pieces]
      .sort((a, b) => usesOf(a) - usesOf(b))
      .slice(0, pieces.size - Math.ceil(pieces.size * NEARLY) + 1);
    let best: StringEntry | undefined;
    let bestScore = NEARLY;
    for (const { entry, pieces: others } of new Set(
      rarest.flatMap((one) => users.get(one) ?? []),
    )) {
      const [few, many] = pieces.size < others.size ? [pieces, others] : [others, pieces];
      let shared = 0;
      for (const piece of few) if (many.has(piece)) shared += 1;
      const score = shared / (pieces.size + others.size - shared);
      if (score >= bestScore) {
        best = entry;
        bestScore = score;
      }
    }
    return best;
  };
}

/**
 * Up to `count` of `candidates` that share the rarest words with `sources`, so
 * a translator can see how these words were put before. Each one adds a word
 * the others don't have.
 */
export async function sharingRareWords(
  sources: readonly string[],
  candidates: readonly StringEntry[],
  count: number,
): Promise<StringEntry[]> {
  const users = await indexByPiece(candidates);
  // A word that is everywhere says nothing. One in fifty is still rare.
  const common = Math.max(5, candidates.length / 50);
  const wanted = new Set(sources.flatMap((source) => [...piecesOf(source)]));
  const rare = [...wanted]
    .filter((piece) => piece.length > 1)
    .map((piece) => (users.get(piece) ?? []).map(({ entry }) => entry))
    .filter((entries) => entries.length > 0 && entries.length <= common)
    .sort((a, b) => a.length - b.length);
  const chosen = new Set<StringEntry>();
  for (const entries of rare) {
    if (chosen.size >= count) break;
    if (entries.some((entry) => chosen.has(entry))) continue;
    chosen.add(
      entries.reduce((best, entry) =>
        entry.sourceText.length < best.sourceText.length ? entry : best,
      ),
    );
  }
  return [...chosen];
}
