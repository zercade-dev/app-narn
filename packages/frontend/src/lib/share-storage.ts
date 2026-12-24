/**
 * The access keys saved in this browser: IndexedDB `narn-shared`, one record per
 * shared project. The vault page of a shared project reads `signingKey` from there.
 */
import { storageSuffix } from './shared-project.js';
import { createBrowserKey, newSalt, type PassphraseSalt } from './share-crypto.js';
import { randomId } from './utils.js';

export interface SavedKey extends PassphraseSalt {
  id: string;
  /** Can be used, but not read or copied. */
  signingKey: CryptoKey;
  /** To show the project in a list before anything is opened. */
  project: string;
  owner: string | null;
  /** The last one the server has told. The owner can move it. */
  endsAt: string;
  /** Only when the server has said so. */
  ended?: true;
}

/** A key a link is being opened with, until the server has confirmed it. */
export interface Opening extends SavedKey {
  /** The public part of `signingKey`, for the server. */
  browserKey: string;
}

interface Place {
  database: string;
  store: string;
}

const KEYS: Place = { database: 'narn-shared', store: 'keys' };
const OPENINGS: Place = { database: 'narn-shared', store: 'openings' };
/** Where the vault page keeps the browser's part of each vault. */
const VAULT_KEYS: Place = { database: 'narn-vault', store: 'device' };

/** `undefined` when there is no such database: only saving something creates one. */
function openDatabase(name: string, canCreate: boolean): Promise<IDBDatabase | undefined> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    let isMissing = false;
    request.onupgradeneeded = () => {
      if (canCreate) {
        for (const { store } of [KEYS, OPENINGS]) {
          request.result.createObjectStore(store, { keyPath: 'id' });
        }
        return;
      }
      isMissing = true;
      request.transaction!.abort();
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => (isMissing ? resolve(undefined) : reject(request.error));
  });
}

async function inStore<T>(
  place: Place,
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T>,
  canCreate = false,
): Promise<T | undefined> {
  const database = await openDatabase(place.database, canCreate);
  if (!database) return undefined;
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(place.store, mode);
      const request = work(transaction.objectStore(place.store));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

/** Empty, too, when the browser doesn't let the page save anything. */
export async function listSavedKeys(): Promise<SavedKey[]> {
  try {
    const keys = await inStore<SavedKey[]>(KEYS, 'readonly', (store) => store.getAll());
    // Anything that can't be opened or shown would only break the list.
    return (keys ?? []).filter(
      (key) => key.signingKey instanceof CryptoKey && !Number.isNaN(Date.parse(key.endsAt)),
    );
  } catch {
    return [];
  }
}

export function getSavedKey(id: string): Promise<SavedKey | undefined> {
  return inStore<SavedKey | undefined>(KEYS, 'readonly', (store) => store.get(id));
}

export async function saveKey(key: SavedKey): Promise<void> {
  await inStore(KEYS, 'readwrite', (store) => store.put(key), true);
}

/** Does nothing if the key was removed in the meantime. */
export async function updateKey(id: string, change: Partial<SavedKey>): Promise<void> {
  const key = await getSavedKey(id);
  if (key) await saveKey({ ...key, ...change });
}

export async function forgetKey(id: string): Promise<void> {
  await inStore(KEYS, 'readwrite', (store) => store.delete(id));
}

export function getOpening(id: string): Promise<Opening | undefined> {
  return inStore<Opening | undefined>(OPENINGS, 'readonly', (store) => store.get(id));
}

/**
 * Answers with what is saved in the end. If an earlier try is still there, that is
 * the one: when only its answer got lost, the server would refuse any other.
 */
export async function startOpening(opening: Opening): Promise<Opening | undefined> {
  // Fails if there is one, also when another tab was faster by a moment.
  await inStore(OPENINGS, 'readwrite', (store) => store.add(opening), true).catch(() => {});
  return getOpening(opening.id);
}

export async function forgetOpening(id: string): Promise<void> {
  await inStore(OPENINGS, 'readwrite', (store) => store.delete(id));
}

/** Gets a `saved` event when a link was opened. A list can be on the page by then. */
export const openedLinks = new EventTarget();

/** The server knows this key, so from now on it is the one for the project. */
export async function keepOpening({ browserKey: _, ...key }: Opening): Promise<void> {
  await saveKey(key);
  openedLinks.dispatchEvent(new Event('saved'));
  await forgetOpening(key.id);
}

/**
 * Whether this browser keeps a key at all. Some can't in private windows, and
 * then the project would be lost with the first reload.
 */
export async function canSaveKeys(): Promise<boolean> {
  // Random, because two tabs can do this at the same time. Nothing lists the openings,
  // so one that stays behind does no harm.
  const id = randomId();
  try {
    const about = { project: '', owner: null, endsAt: '' };
    const saved = await startOpening({ id, ...(await createBrowserKey()), ...newSalt(), ...about });
    return saved?.signingKey instanceof CryptoKey;
  } catch {
    return false;
  } finally {
    await forgetOpening(id).catch(() => {});
  }
}

function forgetDrafts(id: string): void {
  for (const name of Object.keys(localStorage)) {
    if (name.endsWith(storageSuffix(id))) localStorage.removeItem(name);
  }
}

/**
 * For the page of a project that is over. It saves nothing for the project from now on:
 * stores that change once more and requests that end later would bring the texts back.
 */
export function forgetDraftsForGood(id: string): void {
  const { setItem } = Storage.prototype;
  Storage.prototype.setItem = function (name, value) {
    if (!name.endsWith(storageSuffix(id))) setItem.call(this, name, value);
  };
  forgetDrafts(id);
}

async function forgetAllButKey(id: string): Promise<void> {
  forgetDrafts(id);
  await forgetOpening(id);
  await inStore(VAULT_KEYS, 'readwrite', (store) => store.delete(`device_key_${id}`));
}

/** When the access is over. The key stays for the list, and to ask the server why. */
export async function endSharedProject(id: string): Promise<void> {
  await updateKey(id, { ended: true });
  await forgetAllButKey(id);
}

/** Removes the key and everything else this browser remembers about the project. */
export async function forgetSharedProject(id: string): Promise<void> {
  await forgetKey(id);
  await forgetAllButKey(id);
}
