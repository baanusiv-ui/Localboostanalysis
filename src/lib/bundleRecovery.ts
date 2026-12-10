const STALE_BUNDLE_RELOAD_KEY = 'pbos_stale_bundle_reload_ts';
const RELOAD_COOLDOWN_MS = 30_000;

export function isStaleChunkOrReactMismatchError(error: unknown): boolean {
  const message =
    typeof error === 'string'
      ? error
      : error instanceof Error
        ? `${error.name || ''}: ${error.message || ''}`
        : String((error as { message?: unknown } | null)?.message || '');

  return (
    /Cannot read properties of null \(reading 'use(?:State|Effect|Ref|Context|Memo|Callback|Reducer)'\)/i.test(
      message
    ) ||
    /Invalid hook call/i.test(message) ||
    /Failed to fetch dynamically imported module/i.test(message) ||
    /Importing a module script failed/i.test(message) ||
    /Unable to preload CSS/i.test(message) ||
    /ChunkLoadError|Loading (?:CSS )?chunk/i.test(message) ||
    /Expected a JavaScript-or-Wasm module script/i.test(message) ||
    /MIME type of ["']text\/html["']/i.test(message)
  );
}

export async function clearServiceWorkerCaches(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    if ('serviceWorker' in navigator && typeof navigator.serviceWorker.getRegistrations === 'function') {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.allSettled(registrations.map((reg) => reg.unregister()));
    }
  } catch {
    // ignore SW unregister errors in restricted iframes
  }
  try {
    if ('caches' in window && typeof window.caches.keys === 'function') {
      const keys = await window.caches.keys();
      await Promise.allSettled(keys.map((key) => window.caches.delete(key)));
    }
  } catch {
    // ignore Cache Storage errors in restricted contexts
  }
}

export async function clearCachesAndReload(): Promise<void> {
  if (typeof window === 'undefined') return;
  await clearServiceWorkerCaches();
  window.location.reload();
}

export function attemptStaleBundleAutoRecovery(error: unknown): boolean {
  if (typeof window === 'undefined' || !isStaleChunkOrReactMismatchError(error)) {
    return false;
  }
  try {
    const lastReload = Number(window.sessionStorage.getItem(STALE_BUNDLE_RELOAD_KEY) || '0');
    const now = Date.now();
    if (!Number.isFinite(lastReload) || now - lastReload > RELOAD_COOLDOWN_MS) {
      window.sessionStorage.setItem(STALE_BUNDLE_RELOAD_KEY, String(now));
      void clearCachesAndReload();
      return true;
    }
  } catch {
    // ignore storage errors in restricted iframes
  }
  return false;
}

export function installProductionBundleRecovery(): void {
  if (typeof window === 'undefined') return;

  window.addEventListener('vite:preloadError', (event: Event) => {
    const payload = (event as CustomEvent)?.detail ?? (event as { payload?: unknown })?.payload;
    if (attemptStaleBundleAutoRecovery(payload ?? new Error('Failed to fetch dynamically imported module'))) {
      event.preventDefault();
    }
  });

  if ('serviceWorker' in navigator) {
    let hadExistingController = Boolean(navigator.serviceWorker.controller);
    let reloadingForController = false;

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadExistingController) {
        hadExistingController = true;
        return;
      }
      if (reloadingForController) return;
      reloadingForController = true;
      try {
        const lastReload = Number(window.sessionStorage.getItem(STALE_BUNDLE_RELOAD_KEY) || '0');
        const now = Date.now();
        if (!Number.isFinite(lastReload) || now - lastReload > RELOAD_COOLDOWN_MS) {
          window.sessionStorage.setItem(STALE_BUNDLE_RELOAD_KEY, String(now));
          window.location.reload();
        }
      } catch {
        window.location.reload();
      }
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      void navigator.serviceWorker
        .getRegistration()
        .then((reg) => reg?.update())
        .catch(() => {});
    });
  }
}
