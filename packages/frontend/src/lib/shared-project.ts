/**
 * Which shared project this page is for, if any.
 *
 * Somebody with an access key works at `/shared/<key id>/…`, next to whatever
 * account is signed in here. The two must not mix, so in there every request
 * carries a marker and the browser's storage uses names of its own.
 *
 * Without imports, because the stores read the storage while their modules load.
 * By then there has to be one, and the names have to be right.
 */

/** Instead of the browser's own. It forgets everything when the page is closed. */
class MemoryStorage implements Storage {
  [name: string]: unknown;

  get length(): number {
    return Object.keys(this).length;
  }
  key(index: number): string | null {
    return Object.keys(this)[index] ?? null;
  }
  getItem(name: string): string | null {
    return Object.hasOwn(this, name) ? (this[name] as string) : null;
  }
  setItem(name: string, value: string): void {
    this[name] = String(value);
  }
  removeItem(name: string): void {
    delete this[name];
  }
  clear(): void {
    for (const name of Object.keys(this)) delete this[name];
  }
}

function hasStorage(): boolean {
  try {
    return Boolean(globalThis.localStorage);
  } catch {
    return false;
  }
}

// Browsers that block all site data have none, or throw. The app wouldn't even start, so
// it couldn't say what is wrong.
if (!hasStorage()) {
  const value = new MemoryStorage();
  Object.defineProperty(globalThis, 'localStorage', { value, configurable: true });
}

const SHARED_PATH = /^\/shared\/([0-9a-z]{12})(?=\/|$)/;

const address = globalThis.location?.pathname ?? '/';

/** The access key this page works with. `null` in one's own NARN. */
export const sharedKeyId: string | null = SHARED_PATH.exec(address)?.[1] ?? null;

/**
 * Whether this page can use AI. People with an access key edit by hand: in a shared
 * project nothing starts a run, asks an AI or needs provider keys.
 */
export const canUseAi: boolean = sharedKeyId === null;

/** The page that opens links and lists the shared projects of this browser. */
export const isSharedEntry: boolean = sharedKeyId === null && /^\/shared(\/|$)/.test(address);

export function sharedProjectPath(keyId: string, path = '/'): string {
  return `/shared/${keyId}${path}`;
}

/** The address of a screen, from its path in one's own NARN. */
export function withBase(path: string): string {
  return sharedKeyId === null ? path : sharedProjectPath(sharedKeyId, path);
}

export function withoutBase(path: string): string {
  return sharedKeyId === null ? path : path.replace(SHARED_PATH, '') || '/';
}

/**
 * The name to use for anything the browser remembers. Outside of shared projects
 * it stays what it is, because people have saved settings under it.
 */
export function scoped(name: string): string {
  return sharedKeyId === null ? name : name + storageSuffix(sharedKeyId);
}

export function storageSuffix(keyId: string): string {
  return `@${keyId}`;
}

/**
 * The key a link carries after `#`. It leaves the address at once, so it can't end
 * up in a bookmark, a screenshot or a copied address.
 */
export function takeLinkFromAddress(): string | null {
  const { hash, pathname, search } = globalThis.location;
  if (hash.length < 2) return null;
  globalThis.history.replaceState(null, '', pathname + search);
  return hash.slice(1);
}

/** Opening and renewing name their key themselves. */
const MARKED = /^\/(api|auth(?!\/share))\//;

/**
 * Marks every request of this page from now on. The server then answers for the
 * shared project or not at all, never for the account.
 */
export function installShareMarker(): void {
  if (sharedKeyId === null) return;
  const keyId = sharedKeyId;
  const send = globalThis.fetch.bind(globalThis);
  globalThis.fetch = (input, init) => {
    const isRequest = input instanceof Request;
    const url = new URL(isRequest ? input.url : input, globalThis.location.href);
    if (url.origin !== globalThis.location.origin || !MARKED.test(url.pathname)) {
      return send(input, init);
    }
    const headers = new Headers(init?.headers ?? (isRequest ? input.headers : undefined));
    headers.set('X-Narn-Share', keyId);
    return send(input, { ...init, headers });
  };
}
