import { parseNarnKey } from '@zercade-dev/narn-shared';
import { narnSecretMatches } from '../identity/narn-key-secret.js';
import { getApiKeyStore } from '../storage/registry.js';
import type { StoredApiKey } from '../storage/types.js';
import type { AgentContext } from './agent.js';

export interface SignedInAgent {
  agent: Omit<AgentContext, 'origin'>;
  lastUsedAt: Date | null;
}

/** Why a key was refused, worded for the person who set the agent up. */
export class SignInError extends Error {}

/** A key is shown only once, so whoever lost theirs needs another one. */
const NEW_KEY = 'You can create a new one in NARN under "Connect an agent".';

const DELETED = `This NARN API key was deleted or never existed. ${NEW_KEY}`;

/** When a key ends. Throws {@link SignInError} if it already has. */
function endOf(key: StoredApiKey): Date {
  const end = new Date(key.expiresAt);
  if (end.getTime() > Date.now()) return end;
  throw new SignInError(
    'This NARN API key has expired. It can be extended in NARN under "Connect an agent".',
  );
}

/** Looks a key up again that has signed in before. Throws {@link SignInError} if it has ended since. */
export async function checkKeyStillWorks(keyId: string): Promise<void> {
  const stored = await getApiKeyStore().findForSignIn(keyId);
  if (!stored) throw new SignInError(DELETED);
  endOf(stored);
}

/**
 * Finds out whose agent is calling. Works before any tenant is known.
 * Throws {@link SignInError} for anything but a working API key.
 */
export async function signInAgent(authorization: string | undefined): Promise<SignedInAgent> {
  const text = /^Bearer +(\S+) *$/i.exec(authorization ?? '')?.[1];
  if (!text) {
    throw new SignInError(
      'Send a NARN API key as "Authorization: Bearer <key>". Create one in NARN under "Connect an agent".',
    );
  }
  const parsed = parseNarnKey(text);
  if (!parsed.ok) {
    throw new SignInError(
      parsed.reason === 'damaged'
        ? `This NARN API key is incomplete or mistyped. Copy it again. ${NEW_KEY}`
        : `This isn't a NARN API key. ${NEW_KEY}`,
    );
  }
  const { kind, id, secret } = parsed.key;
  if (kind !== 'api') {
    throw new SignInError(
      'This is an access key for a shared project. An agent needs an API key from "Connect an agent".',
    );
  }
  const stored = await getApiKeyStore().findForSignIn(id);
  if (!narnSecretMatches(secret, stored?.secretHash) || !stored) {
    throw new SignInError(DELETED);
  }
  return {
    agent: {
      userId: stored.userId,
      keyId: stored.id,
      keyName: stored.name,
      permissions: new Set(stored.permissions),
      projectIds: stored.projectIds && new Set(stored.projectIds),
      keyEndsAt: endOf(stored),
    },
    lastUsedAt: stored.lastUsedAt === null ? null : new Date(stored.lastUsedAt),
  };
}
