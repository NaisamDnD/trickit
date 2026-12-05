import type { NextConfig } from 'next';
import { withSentryConfig } from '@sentry/nextjs/config';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ['@lick-it/shared'],
  images: {
    unoptimized: true,
  },
  async headers() {
    return [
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
        source: '/audio/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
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
