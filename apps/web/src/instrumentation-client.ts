const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN?.trim();

type SentryModule = typeof import('@sentry/nextjs');

let sentryPromise: Promise<SentryModule> | null = null;
let loadedSentry: SentryModule | null = null;

// Dynamically import and initialize Sentry after hydration so it never blocks first paint.
function loadAndInitSentry(): Promise<SentryModule> | null {
  if (!dsn) return null;
  if (!sentryPromise) {
    sentryPromise = import('@sentry/nextjs').then((Sentry) => {
      Sentry.init({
        dsn,
        environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT?.trim() || process.env.NODE_ENV,
        tracesSampleRate: 0.1,
        replaysSessionSampleRate: 0,
        replaysOnErrorSampleRate: 0,
      });
      loadedSentry = Sentry;
      return Sentry;
    });
  }
  return sentryPromise;
}

if (dsn && typeof window !== 'undefined') {
  const schedule =
    typeof window.requestIdleCallback === 'function'
      ? (cb: () => void) => window.requestIdleCallback(cb, { timeout: 2000 })
      : (cb: () => void) => window.setTimeout(cb, 0);
  schedule(() => {
    void loadAndInitSentry();
  });
}

export function onRouterTransitionStart(
  ...args: Parameters<SentryModule['captureRouterTransitionStart']>
): void {
  if (!dsn) return;
  if (loadedSentry) {
    loadedSentry.captureRouterTransitionStart(...args);
    return;
  }
  void loadAndInitSentry()?.then((Sentry) => {
    Sentry.captureRouterTransitionStart(...args);
  });
}
