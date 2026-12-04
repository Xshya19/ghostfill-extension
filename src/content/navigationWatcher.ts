// ─────────────────────────────────────────────────────────────────────
// Reference-counted SPA navigation watcher for content scripts.
//
// Ensures multiple lifecycle owners (e.g. SmartFabPresenter and
// OTPPageDetector) share a single history.pushState / replaceState hook
// and restore the host page's original history methods only after the
// last subscriber unsubscribes.
// ─────────────────────────────────────────────────────────────────────

const subscribers = new Set<() => void>();

let installed = false;
let lastUrl = '';
let originalPushState: History['pushState'] | null = null;
let originalReplaceState: History['replaceState'] | null = null;
let patchedPushState: History['pushState'] | null = null;
let patchedReplaceState: History['replaceState'] | null = null;
let popstateHandler: (() => void) | null = null;
let hashChangeHandler: (() => void) | null = null;
let titleObserver: MutationObserver | null = null;

function notifyIfUrlChanged(): void {
  if (!installed || typeof location === 'undefined') {
    return;
  }
  const currentUrl = location.href;
  if (currentUrl === lastUrl) {
    return;
  }
  lastUrl = currentUrl;
  // Snapshot so an unsubscription inside a callback never skips siblings.
  for (const callback of [...subscribers]) {
    try {
      callback();
    } catch {
      // Isolate individual listener errors from the page and sibling hooks.
    }
  }
}

function install(): void {
  if (installed || typeof window === 'undefined') {
    return;
  }
  installed = true;
  lastUrl = typeof location !== 'undefined' ? location.href : '';

  const historyObj = window.history;
  originalPushState = historyObj.pushState;
  originalReplaceState = historyObj.replaceState;

  const origPush = originalPushState;
  const origReplace = originalReplaceState;

  patchedPushState = function pushStatePatched(
    this: History,
    ...args: Parameters<History['pushState']>
  ): void {
    origPush.apply(this, args);
    notifyIfUrlChanged();
  };

  patchedReplaceState = function replaceStatePatched(
    this: History,
    ...args: Parameters<History['replaceState']>
  ): void {
    origReplace.apply(this, args);
    notifyIfUrlChanged();
  };

  try {
    historyObj.pushState = patchedPushState;
    historyObj.replaceState = patchedReplaceState;
  } catch {
    // Host page may freeze window.history methods; fall back to events only.
  }

  popstateHandler = () => {
    notifyIfUrlChanged();
  };
  hashChangeHandler = () => {
    notifyIfUrlChanged();
  };

  window.addEventListener('popstate', popstateHandler);
  window.addEventListener('hashchange', hashChangeHandler);

  if (typeof document !== 'undefined' && typeof MutationObserver !== 'undefined') {
    const titleEl = document.querySelector('title');
    if (titleEl) {
      titleObserver = new MutationObserver(() => {
        notifyIfUrlChanged();
      });
      titleObserver.observe(titleEl, { childList: true });
    }
  }
}

function uninstall(): void {
  if (!installed || typeof window === 'undefined') {
    return;
  }
  installed = false;

  if (titleObserver) {
    titleObserver.disconnect();
    titleObserver = null;
  }
  if (popstateHandler) {
    window.removeEventListener('popstate', popstateHandler);
    popstateHandler = null;
  }
  if (hashChangeHandler) {
    window.removeEventListener('hashchange', hashChangeHandler);
    hashChangeHandler = null;
  }

  try {
    if (originalPushState && window.history.pushState === patchedPushState) {
      window.history.pushState = originalPushState;
    }
    if (originalReplaceState && window.history.replaceState === patchedReplaceState) {
      window.history.replaceState = originalReplaceState;
    }
  } catch {
    // Ignore frozen history properties on teardown.
  }

  originalPushState = null;
  originalReplaceState = null;
  patchedPushState = null;
  patchedReplaceState = null;
}

/**
 * Subscribe to client-side SPA URL transitions (`pushState`, `replaceState`,
 * `popstate`, `hashchange`, and `<title>` mutations paired with a URL change).
 *
 * Returns an idempotent unsubscribe function. The shared `window.history`
 * hook is installed lazily on the first subscriber and restored cleanly once
 * the final subscriber detaches.
 */
export function subscribeSpaNavigation(callback: () => void): () => void {
  let active = true;
  subscribers.add(callback);
  if (!installed) {
    install();
  }

  return () => {
    if (!active) {
      return;
    }
    active = false;
    subscribers.delete(callback);
    if (subscribers.size === 0) {
      uninstall();
    }
  };
}

/**
 * Expose current subscriber count for diagnostics and lifecycle tests.
 */
export function getSpaNavigationSubscriberCount(): number {
  return subscribers.size;
}
