import type { NumberChange, OrphanChangeClass } from '../types/orphan.js';
import { mapProse, slotNumbers } from './numbers.js';

export function normalizeCosmetic(text: string): string {
  const spaced = text
    .normalize('NFC')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/ ([.,;:!?])/g, '$1');
  return mapProse(spaced, (prose) => prose.toLowerCase());
}

export function classifyChange(
  oldSource: string,
  newSource: string,
): { changeClass: OrphanChangeClass; numberChanges: NumberChange[] } {
  if (normalizeCosmetic(oldSource) === normalizeCosmetic(newSource)) {
    return { changeClass: 'cosmetic', numberChanges: [] };
  }
  const oldSlots = slotNumbers(oldSource);
  const newSlots = slotNumbers(newSource);
  if (
    oldSlots.numbers.length === newSlots.numbers.length &&
    normalizeCosmetic(oldSlots.slotted) === normalizeCosmetic(newSlots.slotted)
  ) {
    const numberChanges: NumberChange[] = [];
    oldSlots.numbers.forEach((from, index) => {
      const to = newSlots.numbers[index];
      if (to !== undefined && from !== to) numberChanges.push({ index, from, to });
    });
    return { changeClass: 'numbers-only', numberChanges };
  }
  return { changeClass: 'text', numberChanges: [] };
}
