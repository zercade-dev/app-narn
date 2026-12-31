import { forgetPicked } from './picked-key.js';

/**
 * Single indirection for SPA-level auth redirects (cloud mode). Wrapping
 * `window.location.assign` here lets the fetch interceptor stay testable —
 * tests mock this module and assert the target without navigating jsdom.
 *
 * INERT IN OPEN-CORE: the interceptor only calls these targets on cloud-only
 * response bodies (`unauthenticated` → /login, `device-not-enrolled` → /vault),
 * which the open-core server never sends; `/login` and `/vault` exist only in
 * cloud mode.
 */
export function redirectTo(path: string): void {
  // Somebody else can sign in there.
  if (path === '/login') forgetPicked();
  globalThis.location.assign(path);
}

/**
 * Cloud mode: navigates to the /vault device-enrollment/unlock page, carrying
 * a same-origin `?return=` so the user lands back where they were. Every way
 * there goes through here, so the address is built in exactly one place.
 *
 * `guided` shows the page's "step N of 5" header. `key` names the vault key it
 * is about, and the page opens that one if it is a key name it knows. The page
 * goes back by itself after unlocking, so whoever comes to look after their
 * keys needs `stay`.
 */
export function goToVaultSetup(opts?: { guided?: boolean; key?: string; stay?: boolean }): void {
  redirectTo(
    '/vault?return=' +
      encodeURIComponent(location.pathname + location.search) +
      (opts?.guided ? '&guide=1' : '') +
      (opts?.key ? '&key=' + encodeURIComponent(opts.key) : '') +
      (opts?.stay ? '&stay=1' : ''),
  );
}

/**
 * Cloud sign-out: best-effort clear of the session + refresh cookies via the
 * cloud composition root's POST /auth/logout (a /auth/* route, NOT under
 * /api — so a plain fetch, not apiRequest), then navigate to the login page.
 * The redirect runs even when the POST fails, so a network error never
 * strands a signed-out user. Inert in open-core (no /auth/logout or /login
 * there).
 */
export async function logout(): Promise<void> {
  try {
    await fetch('/auth/logout', { method: 'POST' });
  } catch {
    // best-effort — redirect regardless
  }
  redirectTo('/login');
}
