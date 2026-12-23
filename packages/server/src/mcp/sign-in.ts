import { parseNarnKey } from '@zercade-dev/narn-shared';
import { narnSecretMatches } from '../identity/narn-key-secret.js';
import { getApiKeyStore } from '../storage/registry.js';
import type { AgentContext } from './agent.js';

export interface SignedInAgent {
  agent: AgentContext;
  expiresAt: Date;
  lastUsedAt: Date | null;
}

/** Why a key was refused, worded for the person who set the agent up. */
export class SignInError extends Error {}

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
        ? 'This NARN API key is incomplete or mistyped. Copy it again.'
        : 'This isn\'t a NARN API key. Create one in NARN under "Connect an agent".',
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
    throw new SignInError('This NARN API key was deleted or never existed.');
  }
  const expiresAt = new Date(stored.expiresAt);
  if (expiresAt.getTime() <= Date.now()) {
    throw new SignInError('This NARN API key has expired. Create a new one in NARN.');
  }
  return {
    agent: {
      userId: stored.userId,
      keyId: stored.id,
      keyName: stored.name,
      permissions: new Set(stored.permissions),
      projectIds: stored.projectIds && new Set(stored.projectIds),
    },
    expiresAt,
    lastUsedAt: stored.lastUsedAt === null ? null : new Date(stored.lastUsedAt),
  };
}
