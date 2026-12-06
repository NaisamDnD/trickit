'use client';

import React, { useEffect } from 'react';

interface GlobalErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function GlobalError({ error, reset }: GlobalErrorProps) {
  useEffect(() => {
    // Dynamic import keeps Sentry out of the initial client bundle until an uncaught error occurs.
    void import('@sentry/nextjs')
      .then((Sentry) => {
        Sentry.captureException(error);
      })
      .catch(() => {});
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
          backgroundColor: '#0D1B18',
          color: '#F0E5CF',
          fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        }}
      >
        <main
          role="alert"
          style={{
            width: '100%',
            maxWidth: '480px',
            borderRadius: '20px',
            border: '1px solid rgba(212, 186, 130, 0.55)',
            backgroundColor: '#131A2F',
            padding: '32px 28px',
            textAlign: 'center',
            boxShadow: '0 24px 48px -12px rgba(4, 10, 18, 0.75)',
          }}
        >
          <p
            style={{
              margin: 0,
              fontSize: '12px',
              fontWeight: 700,
              letterSpacing: '0.18em',
              textTransform: 'uppercase',
              color: '#EBD191',
            }}
          >
            Trick It · Realm Interrupted
          </p>
          <h1
            style={{
              margin: '12px 0 8px',
              fontSize: '26px',
              lineHeight: 1.2,
              color: '#FFF8E8',
            }}
          >
            A lantern flickered out
          </h1>
          <p
            style={{
              margin: '0 0 24px',
              fontSize: '15px',
              lineHeight: 1.6,
              color: '#D8C5A5',
            }}
          >
            Something unexpected happened while rendering this page. The error has been reported
            so we can mend the storybook.
          </p>

          {error.digest && (
            <p
              style={{
                margin: '0 0 20px',
                fontSize: '12px',
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                color: '#B69A62',
              }}
            >
              Reference: {error.digest}
            </p>
          )}

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'center',
              gap: '12px',
            }}
          >
            <button
              type="button"
              onClick={() => reset()}
              style={{
                minHeight: '44px',
                borderRadius: '9999px',
                border: '1.5px solid #EBD191',
                backgroundColor: '#713D46',
                color: '#FFF8E8',
                padding: '10px 24px',
                fontSize: '14px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Try again
            </button>
            <a
              href="/"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                minHeight: '44px',
                borderRadius: '9999px',
                border: '1px solid rgba(212, 186, 130, 0.55)',
                backgroundColor: '#172B27',
                color: '#F8F0DF',
                padding: '10px 22px',
                fontSize: '14px',
                fontWeight: 600,
                textDecoration: 'none',
              }}
            >
              Return home
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
