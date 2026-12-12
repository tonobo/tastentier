// Reports browser errors to the server log, so problems on devices without a
// reachable console (phones, tablets on the music stand) can be diagnosed.
let sent = 0;

export function reportClientError(kind: string, err: unknown, extra?: string): void {
  if (sent >= 20) return; // a crash loop must not flood the log
  sent++;
  const e = err instanceof Error ? err : new Error(String(err));
  const body = JSON.stringify({
    kind,
    message: e.message.slice(0, 1000),
    stack: (e.stack ?? '').slice(0, 4000),
    extra: extra?.slice(0, 2000),
    url: location.pathname + location.search,
    userAgent: navigator.userAgent,
  });
  try {
    void fetch('/api/client-log', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'tastentier' }, body, keepalive: true }).catch(() => {});
  } catch {
    /* reporting must never throw */
  }
}

export function installErrorReporting(): void {
  window.addEventListener('error', (ev) => reportClientError('error', ev.error ?? ev.message));
  window.addEventListener('unhandledrejection', (ev) => reportClientError('unhandledrejection', ev.reason));
}
