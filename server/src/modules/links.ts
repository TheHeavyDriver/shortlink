import { randomInt } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { nowIso } from '../db.js';

export type LinkStatus = 'active' | 'capped' | 'disabled';

export interface Link {
  id: number;
  slug: string;
  destinationUrl: string;
  maxClicks: number | null;
  clicks: number;
  enabled: boolean;
  createdAt: string;
  status: LinkStatus;
}

export interface CreateLinkInput {
  destinationUrl: string;
  slug?: string;
  /** Accept a numeric string too — the UI sends '' for an empty cap field. */
  maxClicks?: number | string | null;
}

export interface ListOptions {
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface ListResult {
  items: Link[];
  total: number;
  page: number;
  pageSize: number;
}

export type LinkErrorCode = 'validation' | 'slug_taken' | 'not_found';

export class LinkError extends Error {
  readonly code: LinkErrorCode;
  readonly suggestion?: string;
  constructor(code: LinkErrorCode, message: string, suggestion?: string) {
    super(message);
    this.name = 'LinkError';
    this.code = code;
    this.suggestion = suggestion;
  }
}

/* ------------------------------------------------------------------ */
/* Slug helpers                                                        */
/* ------------------------------------------------------------------ */

const SLUG_ALPHABET = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const SLUG_LENGTH = 6;
const SLUG_RE = /^[A-Za-z0-9_-]{1,60}$/;

/** Short, uniform random slug like `k7Bx9q`. */
export function randomSlug(length = SLUG_LENGTH): string {
  let out = '';
  for (let i = 0; i < length; i++) out += SLUG_ALPHABET[randomInt(SLUG_ALPHABET.length)];
  return out;
}

/** Returns a normalized (lowercase, hyphenated) slug or null when impossible. */
export function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .replace(/-+/g, '-')
      .slice(0, 40) || 'link'
  );
}

function defaultSlug(db: DatabaseSync): string {
  for (let attempt = 0; attempt < 10; attempt++) {
    const slug = randomSlug();
    if (hasSlug(db, slug)) continue;
    return slug;
  }
  // Extremely unlikely; guarantee uniqueness by mixing in some entropy.
  return `${randomSlug(8)}${Date.now().toString(36)}`;
}

/** Find the first available variant of a base slug: base, base-2, base-3, ... */
export function findAvailableSlug(db: DatabaseSync, base: string): string {
  const normalized = slugify(base).slice(0, 40);
  if (!hasSlug(db, normalized)) return normalized;
  for (let i = 2; i < 1000; i++) {
    const candidate = `${normalized.slice(0, 40 - String(i).length - 1)}-${i}`;
    if (!hasSlug(db, candidate)) return candidate;
  }
  return defaultSlug(db);
}

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */

export function validateDestinationUrl(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return 'Enter a valid absolute URL starting with http:// or https://.';
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return 'URL must use the http:// or https:// protocol.';
  }
  if (!parsed.hostname) return 'URL must include a hostname.';
  return null;
}

export function validateSlug(slug: string): string | null {
  if (!SLUG_RE.test(slug)) {
    return 'Slug may only contain letters, numbers, hyphens and underscores (max 60 chars).';
  }
  return null;
}

function normalizeCreateInput(input: CreateLinkInput): {
  destinationUrl: string;
  slug: string;
  maxClicks: number | null;
} {
  const destinationUrl = typeof input.destinationUrl === 'string' ? input.destinationUrl.trim() : '';
  const slugRaw = typeof input.slug === 'string' ? input.slug.trim() : '';
  const slug = slugRaw === '' ? '' : slugRaw;
  const maxClicks = input.maxClicks === undefined || input.maxClicks === null || input.maxClicks === ''
    ? null
    : Number(input.maxClicks);
  return { destinationUrl, slug, maxClicks };
}

/* ------------------------------------------------------------------ */
/* Row mapping                                                         */
/* ------------------------------------------------------------------ */

interface LinkRow {
  id: number;
  slug: string;
  destination_url: string;
  max_clicks: number | null;
  clicks: number;
  enabled: number;
  created_at: string;
}

export function rowToLink(row: LinkRow): Link {
  const enabled = row.enabled === 1;
  const capped = row.max_clicks !== null && row.max_clicks > 0 && row.clicks >= row.max_clicks;
  const status: LinkStatus = enabled ? (capped ? 'capped' : 'active') : 'disabled';
  return {
    id: row.id,
    slug: row.slug,
    destinationUrl: row.destination_url,
    maxClicks: row.max_clicks,
    clicks: row.clicks,
    enabled,
    createdAt: row.created_at,
    status,
  };
}

/* ------------------------------------------------------------------ */
/* Operations                                                          */
/* ------------------------------------------------------------------ */

export interface LinksModule {
  create(input: CreateLinkInput): Link;
  list(options?: ListOptions): ListResult;
  getById(id: number): Link | null;
  getBySlug(slug: string): Link | null;
  setEnabled(id: number, enabled: boolean): Link | null;
  remove(id: number): boolean;
}

export function createLinksModule(db: DatabaseSync): LinksModule {
  const insertStmt = db.prepare(
    'INSERT INTO links (slug, destination_url, max_clicks, enabled, created_at) VALUES (?, ?, ?, 1, ?)',
  );
  const getByIdStmt = db.prepare(
    'SELECT id, slug, destination_url, max_clicks, clicks, enabled, created_at FROM links WHERE id = ?',
  );
  const getBySlugStmt = db.prepare(
    'SELECT id, slug, destination_url, max_clicks, clicks, enabled, created_at FROM links WHERE slug = ?',
  );
  const countAllStmt = db.prepare('SELECT COUNT(*) AS n FROM links');
  const countSearchStmt = db.prepare(
    'SELECT COUNT(*) AS n FROM links WHERE slug LIKE ? ESCAPE \'\\\' OR destination_url LIKE ? ESCAPE \'\\\'',
  );
  const listAllStmt = db.prepare(
    'SELECT id, slug, destination_url, max_clicks, clicks, enabled, created_at FROM links ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?',
  );
  const listSearchStmt = db.prepare(
    `SELECT id, slug, destination_url, max_clicks, clicks, enabled, created_at
     FROM links
     WHERE slug LIKE ? ESCAPE '\\' OR destination_url LIKE ? ESCAPE '\\'
     ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
  );
  const setEnabledStmt = db.prepare('UPDATE links SET enabled = ? WHERE id = ?');
  const deleteStmt = db.prepare('DELETE FROM links WHERE id = ?');

  function hasSlug2(slug: string): boolean {
    return getBySlugStmt.get(slug) !== undefined;
  }

  function escapeLike(term: string): string {
    return term.replace(/[\\%_]/g, (ch) => `\\${ch}`);
  }

  return {
    create(input) {
      const { destinationUrl, slug, maxClicks } = normalizeCreateInput(input);

      const urlError = validateDestinationUrl(destinationUrl);
      if (urlError) throw new LinkError('validation', urlError);
      if (slug !== '' && validateSlug(slug)) {
        throw new LinkError('validation', validateSlug(slug)!);
      }
      if (maxClicks !== null && (!Number.isInteger(maxClicks) || maxClicks < 1)) {
        throw new LinkError('validation', 'Click cap must be a positive whole number, or left empty.');
      }

      const finalSlug = slug !== '' ? slug : defaultSlug(db);
      if (hasSlug2(finalSlug)) {
        throw new LinkError('slug_taken', `The slug "${finalSlug}" is already in use.`, findAvailableSlug(db, finalSlug));
      }

      insertStmt.run(finalSlug, destinationUrl, maxClicks, nowIso());
      const row = getBySlugStmt.get(finalSlug) as unknown as LinkRow;
      return rowToLink(row);
    },

    list(options = {}) {
      const page = Math.max(1, Math.floor(options.page ?? 1));
      const pageSize = Math.min(100, Math.max(1, Math.floor(options.pageSize ?? 20)));
      const search = options.search?.trim() ?? '';
      const offset = (page - 1) * pageSize;

      if (search !== '') {
        const pattern = `%${escapeLike(search)}%`;
        const { n } = countSearchStmt.get(pattern, pattern) as unknown as { n: number };
        const rows = listSearchStmt.all(pattern, pattern, pageSize, offset) as unknown as LinkRow[];
        return { items: rows.map(rowToLink), total: Number(n), page, pageSize };
      }

      const { n } = countAllStmt.get() as unknown as { n: number };
      const rows = listAllStmt.all(pageSize, offset) as unknown as LinkRow[];
      return { items: rows.map(rowToLink), total: Number(n), page, pageSize };
    },

    getById(id) {
      const row = getByIdStmt.get(id) as unknown as LinkRow | undefined;
      return row ? rowToLink(row) : null;
    },

    getBySlug(slug) {
      const row = getBySlugStmt.get(slug) as unknown as LinkRow | undefined;
      return row ? rowToLink(row) : null;
    },

    setEnabled(id, enabled) {
      const result = setEnabledStmt.run(enabled ? 1 : 0, id);
      if (result.changes === 0) return null;
      const row = getByIdStmt.get(id) as unknown as LinkRow;
      return rowToLink(row);
    },

    remove(id) {
      const result = deleteStmt.run(id);
      return result.changes > 0;
    },
  };
}

export function hasSlug(db: DatabaseSync, slug: string): boolean {
  return db.prepare('SELECT id FROM links WHERE slug = ?').get(slug) !== undefined;
}