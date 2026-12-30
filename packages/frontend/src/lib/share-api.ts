/**
 * Opening a shared project, staying in it and leaving it (`/auth/share/*`).
 * These requests name their access key themselves and need no account.
 */
import type { NarnKey } from '@zercade-dev/narn-shared';
import type { Proofs } from './human-check.js';
import {
  createBrowserKey,
  newSalt,
  secretFrom,
  signFields,
  toBase64,
  type SignedFields,
} from './share-crypto.js';
import {
  endSharedProject,
  forgetOpening,
  getOpening,
  getSavedKey,
  keepOpening,
  listSavedKeys,
  startOpening,
  updateKey,
  type SavedKey,
} from './share-storage.js';
import { inTurn } from './share-turns.js';

export interface SharedProject {
  project: { id: string; name: string };
  /** The owner's nickname, if they have one. */
  owner: string | null;
  /** What the owner called the person this key is for. */
  name: string;
  languages: string[];
  endsAt: string;
  /** When the passphrase is needed again at the latest. */
  sessionEndsAt: string;
  /** Whether an account is signed in in this browser, too. */
  signedIn: boolean;
}

export interface NewLink {
  state: 'new';
  keyId: string;
  project: { id: string; name: string };
  owner: string | null;
  name: string;
  languages: string[];
  endsAt: string;
  termsVersion: string;
  /** The account signed in here belongs to the project already. */
  member: boolean;
}

export type Inspection =
  | NewLink
  /** `here`: this browser opened it once, even if it lost its key since. */
  | { state: 'used'; here: boolean }
  | { state: 'link-expired' }
  | { state: 'ended' };

/** `code` is the server's word for what went wrong, and `data` its whole answer. */
export class ShareError extends Error {
  constructor(
    readonly code: string,
    readonly data: Readonly<Record<string, unknown>> = {},
  ) {
    super(code);
    this.name = 'ShareError';
  }
}

type Problem = 'problem.tooMany' | 'problem.securityCheck' | 'problem.unreachable';

/** What to tell somebody who can only try again. The key of a text in `shared`. */
export function problemOf(err: unknown): Problem {
  const code = err instanceof ShareError ? err.code : undefined;
  if (code === 'too-many-requests') return 'problem.tooMany';
  return code === 'check-failed' ? 'problem.securityCheck' : 'problem.unreachable';
}

async function send<T>(action: string, body: object): Promise<T> {
  const response = await fetch(`/auth/share/${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  if (response.status === 204) return undefined as T;
  if (response.ok) return (await response.json()) as T;
  // Only the web version has shared projects.
  if (response.status === 404) throw new ShareError('not-here');
  const answer = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  throw new ShareError(typeof answer.error === 'string' ? answer.error : 'share-failed', answer);
}

export function inspectLink(key: string): Promise<Inspection> {
  return send('inspect', { key });
}

type Signer = Pick<SavedKey, 'id' | 'signingKey'>;

/** What a request says to show that it comes from the key. The server accepts it once. */
async function sign(
  signer: Signer,
  action: SignedFields['action'],
  more: Pick<SignedFields, 'secret' | 'link' | 'browserKey'> = {},
): Promise<object> {
  const keyId = signer.id;
  const { challenge } = await send<{ challenge: string }>('challenge', { keyId });
  const signed = { keyId, challenge, ...more };
  return { ...signed, signature: await signFields(signer.signingKey, { action, ...signed }) };
}

const sendRenewal = async (signer: Signer): Promise<SharedProject> =>
  send('renew', await sign(signer, 'renew'));

/**
 * What may work the second time: a challenge is lost when another tab opens or
 * renews the session in between, and the proof of a person can be too old.
 */
const WORTH_ANOTHER_TRY = new Set(['invalid-key', 'check-failed']);

async function twiceIfNeeded<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    if (err instanceof ShareError && WORTH_ANOTHER_TRY.has(err.code)) return work();
    throw err;
  }
}

/** Answers that come before the server looks at the proof of a person. */
const BEFORE_THE_PROOF = new Set(['terms-changed', 'too-many-requests']);

/**
 * Asks for the proof first. A person may take their time for it, and meanwhile the
 * challenge would get too old and other tabs couldn't use the key.
 */
function sendOpen(
  signer: Signer,
  signed: Pick<SignedFields, 'secret' | 'link' | 'browserKey'>,
  { proof, usedUp }: Proofs,
  more: object = {},
): Promise<SharedProject> {
  return twiceIfNeeded(async () => {
    const check = await proof();
    return inTurn(signer.id, async () => {
      const body = { ...(await sign(signer, 'open', signed)), ...more, check };
      return send<SharedProject>('open', body).catch((err: unknown) => {
        if (!(err instanceof ShareError && BEFORE_THE_PROOF.has(err.code))) usedUp(check);
        throw err;
      });
    });
  });
}

/** Answers after which the key of an opening never opens anything. */
const REFUSED = new Set(['used', 'link-expired', 'ended']);

/**
 * Opens a link for the first time. From then on it opens nothing any more, so the
 * browser's key is saved and read back before the server hears of it. A key that
 * is already there for the project is only replaced once the server knows the new one.
 */
export async function openLink(
  link: NarnKey,
  { project, owner, endsAt, termsVersion }: NewLink,
  passphrase: string,
  proofs: Proofs,
): Promise<SharedProject> {
  const about = { projectId: project.id, project: project.name, owner, endsAt };
  const opening = await createBrowserKey()
    .then((key) => startOpening({ id: link.id, ...key, ...newSalt(), ...about }))
    .catch(() => undefined);
  if (!opening) throw new ShareError('not-saved');
  const { browserKey } = opening;
  const signed = {
    secret: await secretFrom(passphrase, opening),
    link: toBase64(link.secret),
    browserKey,
  };
  try {
    const shared = await sendOpen(opening, signed, proofs, { termsVersion });
    await keepOpening(opening);
    return shared;
  } catch (err) {
    if (!(err instanceof ShareError && REFUSED.has(err.code))) throw err;
    await forgetOpening(link.id);
    if (err.code !== 'used') throw err;
    // Used by this browser, maybe: in another tab, or by a first try whose answer came
    // late. Then the passphrase of that time counts, and the person has to know. So
    // the project never opens before this one was checked.
    const saved = await getSavedKey(link.id).catch(() => undefined);
    if (!saved) throw err;
    return openSaved(saved, passphrase, proofs).catch((again: unknown) => {
      // A key from before there was a new link, which another browser has used.
      throw again instanceof ShareError && again.code === 'replaced' ? err : again;
    });
  }
}

/** Whether the project belongs to this key, even if it can't be used right now. */
async function isTheKey(key: SavedKey): Promise<boolean> {
  try {
    await inTurn(key.id, () => twiceIfNeeded(() => sendRenewal(key)));
    return true;
  } catch (err) {
    if (!(err instanceof ShareError)) throw err;
    if (['share-session-ended', 'locked', 'ended'].includes(err.code)) return true;
    if (['replaced', 'invalid-key'].includes(err.code)) return false;
    throw err;
  }
}

/**
 * Whether this browser is the one that opened the link. If the answer to that got
 * lost, its key is saved for good now.
 */
export async function hasTheKey(keyId: string): Promise<boolean> {
  const saved = await getSavedKey(keyId).catch(() => undefined);
  if (saved && (await isTheKey(saved))) return true;
  const opening = await getOpening(keyId).catch(() => undefined);
  if (!opening || !(await isTheKey(opening))) return false;
  await keepOpening(opening);
  return true;
}

/** Every opening after the first. */
export async function openSaved(
  saved: SavedKey,
  passphrase: string,
  proofs: Proofs,
): Promise<SharedProject> {
  const secret = await secretFrom(passphrase, saved);
  return remember(saved, await sendOpen(saved, { secret }, proofs));
}

/** Goes on without the passphrase, as long as the session is alive. */
export async function renew(saved: SavedKey): Promise<SharedProject> {
  try {
    return await remember(saved, await twiceIfNeeded(() => sendRenewal(saved)));
  } catch (err) {
    if (err instanceof ShareError && err.code === 'share-session-ended') {
      const { endsAt } = err.data;
      if (typeof endsAt === 'string' && endsAt !== saved.endsAt) {
        await updateKey(saved.id, { endsAt }).catch(() => {});
      }
    }
    throw err;
  }
}

const hasPassed = ({ ended, endsAt }: SavedKey): boolean =>
  !ended && Date.parse(endsAt) <= Date.now();

/** Answers whether something about the key is new. */
async function checkEnd(before: SavedKey): Promise<boolean> {
  const { id } = before;
  await inTurn(id, async () => {
    const key = await getSavedKey(id);
    // Another tab may have asked in the meantime.
    if (!key || !hasPassed(key)) return;
    await renew(key).catch((err: unknown) => {
      // The server forgets a key some time after its project was deleted.
      if (err instanceof ShareError && ['ended', 'invalid-key'].includes(err.code)) {
        return endSharedProject(id).catch(() => {});
      }
    });
  });
  const now = await getSavedKey(id);
  return now?.endsAt !== before.endsAt || now.ended !== before.ended;
}

/**
 * Asks the server about the saved keys whose end date has passed, because the owner
 * may have moved it. Answers whether something about them is new.
 */
export async function checkPassedEnds(): Promise<boolean> {
  const passed = (await listSavedKeys()).filter(hasPassed);
  return (await Promise.all(passed.map(checkEnd))).includes(true);
}

export async function closeSession(keyId: string): Promise<void> {
  await send('close', { keyId });
}

/**
 * The names and the end date can change, and a key that was refused may work after all.
 * The project opens without that, too, on a full disk.
 */
async function remember(saved: SavedKey, shared: SharedProject): Promise<SharedProject> {
  const { project, owner, endsAt } = shared;
  const about = {
    projectId: project.id,
    project: project.name,
    owner,
    endsAt,
    refused: undefined,
  } as const;
  const names = Object.keys(about) as (keyof typeof about)[];
  if (names.some((name) => saved[name] !== about[name])) {
    await updateKey(saved.id, about).catch(() => {});
  }
  return shared;
}
