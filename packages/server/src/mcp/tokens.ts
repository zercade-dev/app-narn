/**
 * A rough count of what a text costs an agent to read or write: four letters
 * of English make a token, and other scripts come close to one per character.
 */
export function tokensOf(text: string): number {
  let others = 0;
  for (const char of text) if (char > '\x7f') others += 1;
  return Math.ceil((text.length - others) / 4) + others;
}

/** Whether there is still room for a text in the answer. If so, the text takes it. */
export type HasRoomFor = (text: string) => boolean;

export function room(maxTokens: number): HasRoomFor {
  let left = maxTokens;
  return (text) => {
    const tokens = tokensOf(text);
    if (tokens > left) return false;
    left -= tokens;
    return true;
  };
}
