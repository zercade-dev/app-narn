/**
 * What the app knows about the API key of each provider: how it finds out
 * whether a key is free tier or billed, and what follows from the answer.
 */
import { tierOfKey, type KeyTier } from '@zercade-dev/narn-shared';
import { providerOfKey } from './simple-provider.js';

export interface KeyFacts {
  /** The provider, also for the key of an instance. Absent for a name the app doesn't know. */
  base?: string;
  /**
   * `required`: only the user can tell, so saving a new key waits for the answer.
   * `preset-billed`: this provider has no free keys, so "Billed" is preselected.
   * `from-key`: the key itself tells. `optional`: nothing depends on the answer.
   */
  ask: 'required' | 'preset-billed' | 'from-key' | 'optional';
  /** How this provider's free keys end. */
  freeKeySuffix?: string;
  /** NARN Freeway only uses models that cost nothing with any key. */
  freeWithAnyKey?: true;
}

const FACTS: Readonly<Record<string, KeyFacts>> = {
  google: { ask: 'required' },
  groq: { ask: 'required' },
  // The list of free models has these two properties as well. A copy keeps that
  // whole list out of the browser, and a test compares the two.
  openrouter: { ask: 'required', freeWithAnyKey: true },
  deepl: { ask: 'from-key', freeKeySuffix: ':fx' },
  copilot: { ask: 'required' },
  anthropic: { ask: 'preset-billed' },
  openai: { ask: 'preset-billed' },
  deepseek: { ask: 'preset-billed' },
};

export function keyFacts(vaultKey: string): KeyFacts {
  const base = providerOfKey(vaultKey);
  return base === undefined ? { ask: 'optional' } : { base, ...FACTS[base] };
}

/** The kind of key that `value` says it is, where a key tells that itself. */
export function tierFromKey(facts: KeyFacts, value: string): KeyTier | undefined {
  if (facts.ask !== 'from-key' || !value.trim()) return undefined;
  return tierOfKey(facts, value, undefined);
}
