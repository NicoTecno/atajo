import type { ApiError, CreatedLink, CreateLinkBody, LinkSummary, Stats } from '../../shared/types.ts';

export class RequestError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch {
    throw new RequestError('network', 'No hay conexión con el servidor.');
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as ApiError | null;
    throw new RequestError(body?.error ?? 'error', body?.message ?? 'El servidor no respondió como se esperaba.');
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

const json = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

const auth = (key: string) => ({ authorization: `Bearer ${key}` });

export const api = {
  create: (body: CreateLinkBody) => request<CreatedLink>('/api/links', json(body)),
  summary: (links: { slug: string; key: string }[]) =>
    request<{ links: LinkSummary[] }>('/api/links/summary', json({ links })),
  stats: (slug: string, key: string, days: number, signal?: AbortSignal) => {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return request<Stats>(`/api/links/${slug}/stats?days=${days}&tz=${encodeURIComponent(tz)}`, {
      headers: auth(key),
      signal,
    });
  },
  remove: (slug: string, key: string) =>
    request<void>(`/api/links/${slug}`, { method: 'DELETE', headers: auth(key) }),
};
