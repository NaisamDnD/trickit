// NEXT_PUBLIC_* values are inlined at build time, so each one must be read by its literal name.
function url(raw: string | undefined, fallback: string): string {
  return (raw?.trim() || fallback).replace(/\/+$/, '');
}

export const SOCKET_URL = url(process.env.NEXT_PUBLIC_SOCKET_URL, 'http://localhost:4000');
export const SITE_URL = url(process.env.NEXT_PUBLIC_SITE_URL, 'https://trickit.nrgnaisam.workers.dev');
/** Remote card storage base (e.g. a Supabase public bucket); empty when cards are served from `/cards`. */
export const CARD_BASE_URL = url(process.env.NEXT_PUBLIC_CARD_BASE_URL, '');
export const ADSENSE_CLIENT = process.env.NEXT_PUBLIC_ADSENSE_CLIENT?.trim() ?? '';
export const ADSENSE_SLOT = process.env.NEXT_PUBLIC_ADSENSE_SLOT?.trim() ?? '';
