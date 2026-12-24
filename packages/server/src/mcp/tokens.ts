/**
 * A rough count of what a text costs an agent to read or write: four letters
 * of English make a token, and other scripts come close to one per character.
 */
export function tokensOf(text: string): number {
  let others = 0;
  for (const char of text) if (char > '\x7f') others += 1;
  return Math.ceil((text.length - others) / 4) + others;
}
