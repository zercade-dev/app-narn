import { useState } from 'react';

/** Fades a new text in. */
export const TEXT_ARRIVAL_CLASS = 'animate-in fade-in-0 duration-400 motion-reduce:animate-none';

/**
 * Tells when the text of a cell on screen was replaced, other than by typing: 0
 * while there is nothing to show, else another number for each arrival. Used as
 * the `key` of the element with the text, it starts the animation again.
 *
 * `scope` is what else the cell can be switched to, such as its language: the
 * text that comes with another scope has not arrived, it was asked for.
 */
export function useTextArrival(text: string, typed: boolean, scope = ''): number {
  const [last, setLast] = useState({ text, scope, count: 0, arrived: false });
  if (last.text !== text || last.scope !== scope) {
    setLast({ text, scope, count: last.count + 1, arrived: last.scope === scope && !typed });
  }
  return last.arrived ? last.count : 0;
}
