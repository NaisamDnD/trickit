import type { MetadataRoute } from 'next';

function getSiteUrl(): string {
  const raw =
    process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    'https://lick-it.vercel.app';
  return raw.replace(/\/+$/, '');
}

export default function robots(): MetadataRoute.Robots {
  const siteUrl = getSiteUrl();
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: ['/room/', '/account', '/settings'],
      },
    ],
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}
