import type { RequestHandler } from 'express';

const CACHE_MS = 5_000;

export function createReadinessHandler(
  checkCoreDependencies: () => Promise<unknown>,
  isAiConfigured: () => boolean,
  timeoutMs = 2_000,
): RequestHandler {
  let pending: Promise<boolean> | undefined;
  let latest: { reachable: boolean; expiresAt: number } | undefined;

  function probeCoreDependencies(): Promise<boolean> {
    if (latest && latest.expiresAt > Date.now()) return Promise.resolve(latest.reachable);
    if (pending) return pending;

    const check = Promise.resolve().then(checkCoreDependencies).then(() => true, () => false);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), timeoutMs);
    });
    const result = Promise.race([check, deadline]).then((reachable) => {
      if (timer !== undefined) clearTimeout(timer);
      latest = { reachable, expiresAt: Date.now() + CACHE_MS };
      return reachable;
    });
    pending = result;
    // A timed-out SDK call can still be running. Keep at most one probe active.
    void check.then(() => { pending = undefined; });
    return result;
  }

  return async (_req, res) => {
    const coreReachable = await probeCoreDependencies();
    let aiConfigured = false;
    try { aiConfigured = isAiConfigured(); } catch { /* configuration unavailable */ }
    const status = !coreReachable ? 'unavailable' : aiConfigured ? 'ready' : 'degraded';
    res.setHeader('Cache-Control', 'no-store');
    res.status(coreReachable ? 200 : 503).json({
      status,
      service: 'paanagam-intelligence-api',
      timestamp: new Date().toISOString(),
      dependencies: {
        firebase: coreReachable ? 'reachable' : 'unavailable',
        ai: aiConfigured ? 'configured' : 'unconfigured',
      },
    });
  };
}
