/**
 * The check that somebody is a person, before a shared project opens. The server
 * brings it along as a module, so the app doesn't have to know who makes it.
 */
export interface CheckOptions {
  /** A language of this app. */
  language: string;
  isDark: boolean;
  /** A proof, which the server accepts once. */
  onProof: (proof: string) => void;
  /** The last proof doesn't count any more, or the check is in trouble. It goes on by itself. */
  onLost: () => void;
  /** Whether it is the person's turn now, for example to tick a box. */
  onTurn: (isTheirs: boolean) => void;
}

export interface CheckWidget {
  /** Makes another proof. */
  again: () => void;
  remove: () => void;
}

export interface CheckModule {
  /**
   * Shows the check in `box`. Resolves once it is there and tells about nothing
   * before that. May be called again when it failed. `null` when this server wants
   * no check.
   */
  start: ((box: HTMLElement, options: CheckOptions) => Promise<CheckWidget>) | null;
}

const CHECK_URL = '/auth/share/check.js';
const GIVE_UP_AFTER_MS = 20_000;

let tries = 0;
let loaded: CheckModule | undefined;

/**
 * Asks at another address with every try. For the same one, the browser would go on waiting
 * for a try that hangs, and it remembers when a module couldn't be loaded.
 */
export async function loadCheckModule(): Promise<CheckModule> {
  if (loaded) return loaded;
  const url = tries === 0 ? CHECK_URL : `${CHECK_URL}?try=${tries}`;
  tries += 1;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    loaded = await Promise.race([
      import(/* @vite-ignore */ url) as Promise<CheckModule>,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('The check takes too long')), GIVE_UP_AFTER_MS);
      }),
    ]);
    return loaded;
  } finally {
    clearTimeout(timer);
  }
}
