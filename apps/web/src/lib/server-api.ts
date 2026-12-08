import { SOCKET_URL } from './env';
import { getSupabaseClient } from './supabase';

export class ServerApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ServerApiError';
    this.status = status;
  }
}

export interface ServerApiRequestOptions {
  method: 'GET' | 'POST';
  unauthenticatedMessage?: string;
  fallbackError?: string;
}

/**
 * Calls a Supabase-authenticated JSON endpoint on the game server.
 * Throws `ServerApiError` with status 401 when no session token is present,
 * or the HTTP status code for non-2xx responses.
 */
export async function callServerApi<T>(
  path: string,
  options: ServerApiRequestOptions,
): Promise<T> {
  const { data } = (await getSupabaseClient()?.auth.getSession()) ?? { data: { session: null } };
  const token = data.session?.access_token;
  if (!token) {
    throw new ServerApiError(options.unauthenticatedMessage ?? 'Not signed in.', 401);
  }
  const res = await fetch(`${SOCKET_URL}${path}`, {
    method: options.method,
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = (await res.json().catch(() => ({}))) as unknown;
  if (!res.ok) {
    const serverError =
      body &&
      typeof body === 'object' &&
      'error' in body &&
      typeof (body as { error?: unknown }).error === 'string'
        ? (body as { error: string }).error
        : undefined;
    throw new ServerApiError(serverError ?? options.fallbackError ?? 'Request failed.', res.status);
  }
  return body as T;
}
