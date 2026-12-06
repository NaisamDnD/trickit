import type { NextConfig } from 'next';
import { withSentryConfig } from '@sentry/nextjs/config';
import { ADSENSE_CLIENT, CARD_BASE_URL, SOCKET_URL } from './src/lib/env';

function parseHttpAndWsOrigins(rawUrl: string | undefined): string[] {
  const trimmed = rawUrl?.trim();
  if (!trimmed) return [];
  try {
    const parsed = new URL(trimmed);
    const httpOrigin = parsed.origin;
    const wsProtocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsOrigin = `${wsProtocol}//${parsed.host}`;
    return [httpOrigin, wsOrigin];
  } catch {
    return [];
  }
}

function parseHttpOrigin(rawUrl: string | undefined): string | null {
  const trimmed = rawUrl?.trim();
  if (!trimmed) return null;
  try {
    return new URL(trimmed).origin;
  } catch {
    return null;
  }
}

function buildContentSecurityPolicy(): string {
  const isDev = process.env.NODE_ENV !== 'production';

  const connectOrigins = new Set<string>([
    "'self'",
    ...parseHttpAndWsOrigins(SOCKET_URL),
    ...parseHttpAndWsOrigins(process.env.NEXT_PUBLIC_SUPABASE_URL),
    'https://*.supabase.co',
    'wss://*.supabase.co',
    'https://*.ingest.sentry.io',
    'https://*.ingest.us.sentry.io',
    'https://*.ingest.de.sentry.io',
    'https://vitals.vercel-insights.com',
    'https://va.vercel-scripts.com',
  ]);

  const sentryDsnOrigin = parseHttpOrigin(process.env.NEXT_PUBLIC_SENTRY_DSN);
  if (sentryDsnOrigin) connectOrigins.add(sentryDsnOrigin);

  const imgOrigins = new Set<string>(["'self'", 'data:', 'blob:', 'https://*.supabase.co']);
  const cardBaseOrigin = parseHttpOrigin(CARD_BASE_URL);
  if (cardBaseOrigin) {
    imgOrigins.add(cardBaseOrigin);
    connectOrigins.add(cardBaseOrigin);
  }
  const supabaseOrigin = parseHttpOrigin(process.env.NEXT_PUBLIC_SUPABASE_URL);
  if (supabaseOrigin) {
    imgOrigins.add(supabaseOrigin);
  }

  const scriptSrc = [
    "'self'",
    "'unsafe-inline'",
    ...(isDev ? ["'unsafe-eval'"] : []),
    'https://va.vercel-scripts.com',
  ];
  const frameSrc = ["'self'"];
  if (ADSENSE_CLIENT) {
    scriptSrc.push(...ADSENSE_ORIGINS);
    frameSrc.push(...ADSENSE_ORIGINS);
    ADSENSE_ORIGINS.forEach((origin) => connectOrigins.add(origin));
    imgOrigins.add('https:');
  }

  const directives = [
    "default-src 'self'",
    `script-src ${scriptSrc.join(' ')}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src ${Array.from(imgOrigins).join(' ')}`,
    "font-src 'self' data:",
    "media-src 'self' blob:",
    `connect-src ${Array.from(connectOrigins).join(' ')}`,
    `frame-src ${frameSrc.join(' ')}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ];

  return directives.join('; ');
}

// Google's AdSense CSP guidance: ads pull scripts, frames and images from many Google and advertiser hosts.
const ADSENSE_ORIGINS = [
  'https://*.googlesyndication.com',
  'https://*.doubleclick.net',
  'https://*.google.com',
  'https://*.gstatic.com',
  'https://*.adtrafficquality.google',
  'https://fundingchoicesmessages.google.com',
];

const PERMISSIONS_POLICY =
  'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ['@lick-it/shared'],
  images: {
    unoptimized: true,
  },
  async headers() {
    const csp = buildContentSecurityPolicy();
    return [
      {
        source: '/assets/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
        ],
      },
      {
        source: '/cards/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
        ],
      },
      {
        // Placed after /cards/:path* so manifest.json overrides the immutable card asset rule (L11).
        source: '/cards/manifest.json',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=3600, must-revalidate',
          },
        ],
      },
      {
        source: '/audio/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
        ],
      },
      {
        source: '/:path*',
        headers: [
          {
            key: 'Content-Security-Policy',
            value: csp,
          },
          {
            key: 'Permissions-Policy',
            value: PERMISSIONS_POLICY,
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'X-Frame-Options',
            value: 'DENY',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
        ],
      },
    ];
  },
};

const hasSentryDsn = Boolean(process.env.NEXT_PUBLIC_SENTRY_DSN?.trim());
const hasSentryAuthToken = Boolean(process.env.SENTRY_AUTH_TOKEN?.trim());

export default hasSentryDsn
  ? withSentryConfig(nextConfig, {
      org: process.env.SENTRY_ORG,
      project: process.env.SENTRY_PROJECT,
      authToken: process.env.SENTRY_AUTH_TOKEN,
      silent: !process.env.CI,
      telemetry: false,
      sourcemaps: {
        disable: !hasSentryAuthToken,
      },
    })
  : nextConfig;
