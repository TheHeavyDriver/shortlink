import type { DayBucket, Link, LinkDetail, ListResult } from './types';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    /** Extra fields from the server error, e.g. a suggested alternative slug. */
    public readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

interface ErrorBody {
  error?: { code?: string; message?: string; suggestion?: string };
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: init?.body ? { 'Content-Type': 'application/json', ...init.headers } : init?.headers,
  });

  if (!res.ok) {
    let body: ErrorBody | null = null;
    try {
      body = (await res.json()) as ErrorBody;
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(
      res.status,
      body?.error?.code ?? 'error',
      body?.error?.message ?? `Request failed (${res.status})`,
      body?.error?.suggestion ? { suggestion: body?.error?.suggestion } : {},
    );
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const api = {
  listLinks(options: { search?: string; page?: number; pageSize?: number } = {}) {
    const qs = new URLSearchParams();
    if (options.search) qs.set('search', options.search);
    qs.set('page', String(options.page ?? 1));
    qs.set('pageSize', String(options.pageSize ?? 10));
    return request<ListResult>(`/api/links?${qs}`);
  },

  createLink(body: { destinationUrl: string; slug?: string; maxClicks?: number }) {
    return request<Link>('/api/links', { method: 'POST', body: JSON.stringify(body) });
  },

  getLink(id: number) {
    return request<LinkDetail>(`/api/links/${id}`);
  },

  setEnabled(id: number, enabled: boolean) {
    return request<Link>(`/api/links/${id}`, { method: 'PATCH', body: JSON.stringify({ enabled }) });
  },

  deleteLink(id: number) {
    return request<void>(`/api/links/${id}`, { method: 'DELETE' });
  },

  aiStatus() {
    return request<{ available: boolean }>('/api/ai');
  },

  suggestSlug(destinationUrl: string) {
    return request<{ slug: string; source: 'ai' | 'fallback' | 'none' }>('/api/links/suggest-slug', {
      method: 'POST',
      body: JSON.stringify({ destinationUrl }),
    });
  },

  summarizeClicks(id: number) {
    return request<{ summary: string }>(`/api/links/${id}/summary`, { method: 'POST' });
  },
};

export function shortUrlFor(slug: string): string {
  return `${window.location.origin}/r/${slug}`;
}

export type { DayBucket, Link, LinkDetail, ListResult };