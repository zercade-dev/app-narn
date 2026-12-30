import { StrictMode, Suspense, lazy } from 'react';
import * as React from 'react';
import * as ReactDOM from 'react-dom';
import { createRoot } from 'react-dom/client';
import './index.css';
import './i18n/index.js';
import { useUiSettings } from './stores/ui-settings-store.js';
import { activateTheme, applyThemeAttribute } from './themes/theme-registry.js';
import App from './App.js';
import { ErrorBoundary } from './components/error/ErrorBoundary.js';
import { leaveKeysToInputMethod } from './lib/input-method.js';
import { startForGuests } from './lib/shared-start.js';
import {
  installShareMarker,
  isSharedEntry,
  sharedKeyId,
  takeLinkFromAddress,
} from './lib/shared-project.js';

const SharedProjectPage = lazy(() => import('./components/shared/SharedProjectPage.js'));
const SharedEntry = lazy(() => import('./components/shared/SharedEntry.js'));

// Both before anything else can send a request or log the address.
installShareMarker();
const firstLink = isSharedEntry ? takeLinkFromAddress() : null;
if (sharedKeyId || isSharedEntry) await startForGuests();

leaveKeysToInputMethod();

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('Root element not found');

// Load the active theme's CSS/fonts before first paint (no-op for default).
// Top-level await is fine here: the module graph is ESM and the loading
// splash in index.html is visible while this resolves. If the theme's lazy
// chunk fails to load (e.g. transient network error), fall back to the
// default theme rather than wedging the app at the loading splash.
try {
  await activateTheme(useUiSettings.getState().theme);
} catch {
  // Theme chunk failed to load (e.g. transient network error): fall back to
  // the default theme rather than wedging the app at the loading splash.
  // The stored choice is kept — the next successful load restores it.
  applyThemeAttribute('default');
}

createRoot(rootEl).render(
  <StrictMode>
    <ErrorBoundary>
      <Suspense>
        {sharedKeyId ? (
          <SharedProjectPage />
        ) : isSharedEntry ? (
          <SharedEntry firstLink={firstLink} />
        ) : (
          <App />
        )}
      </Suspense>
    </ErrorBoundary>
  </StrictMode>,
);

// Dev-only axe-core accessibility audit. Placed after render() so the top-level
// await never delays the initial React paint. The dynamic import keeps the
// package out of production bundles; results stream to the devtools console.
if (import.meta.env.DEV) {
  const { default: axe } = await import('@axe-core/react');
  axe(React, ReactDOM, 1000);
}
