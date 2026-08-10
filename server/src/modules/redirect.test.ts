import { describe, expect, it, beforeEach } from 'vitest';
import { openDatabase } from '../db.js';
import { createLinksModule } from './links.js';
import { resolveShortLink } from './redirect.js';

let db: ReturnType<typeof openDatabase>;

beforeEach(() => {
  db = openDatabase(':memory:');
});

const links = () => createLinksModule(db);

function clickCount(slug: string): number {
  const row = db
    .prepare('SELECT COUNT(*) AS n FROM clicks c JOIN links l ON l.id = c.link_id WHERE l.slug = ?')
    .get(slug) as { n: number };
  return Number(row.n);
}

describe('redirect + click recording', () => {
  it('redirects to the destination and records a click with referrer', () => {
    links().create({ destinationUrl: 'https://blog.example.com/post', slug: 'post' });

    const result = resolveShortLink(db, 'post', 'https://newsletter.example.com/issue-9');
    expect(result).toEqual({ kind: 'redirect', destinationUrl: 'https://blog.example.com/post' });
    expect(clickCount('post')).toBe(1);

    const click = db.prepare('SELECT referrer, clicked_at FROM clicks').get() as {
      referrer: string | null;
      clicked_at: string;
    };
    expect(click.referrer).toBe('https://newsletter.example.com/issue-9');
    expect(click.clicked_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });

  it('records clicks without a referrer', () => {
    links().create({ destinationUrl: 'https://a.example', slug: 'x' });
    resolveShortLink(db, 'x', null);
    const click = db.prepare('SELECT referrer FROM clicks').get() as { referrer: string | null };
    expect(click.referrer).toBeNull();
  });

  it('returns not_found for an unknown slug and records nothing', () => {
    expect(resolveShortLink(db, 'nope', null)).toEqual({ kind: 'not_found' });
    expect(clickCount('nope')).toBe(0);
  });

  it('returns gone for a disabled link', () => {
    const m = links();
    const link = m.create({ destinationUrl: 'https://a.example', slug: 'off' });
    m.setEnabled(link.id, false);
    expect(resolveShortLink(db, 'off', null)).toEqual({ kind: 'gone' });
    expect(clickCount('off')).toBe(0);
  });

  it('serves exactly maxClicks redirects, then 410 — never over-serving', () => {
    links().create({ destinationUrl: 'https://a.example', slug: 'cap', maxClicks: 3 });

    const results = [1, 2, 3].map(() => resolveShortLink(db, 'cap', null));
    expect(results).toEqual([
      { kind: 'redirect', destinationUrl: 'https://a.example' },
      { kind: 'redirect', destinationUrl: 'https://a.example' },
      { kind: 'redirect', destinationUrl: 'https://a.example' },
    ]);
    expect(resolveShortLink(db, 'cap', null)).toEqual({ kind: 'gone' });
    expect(clickCount('cap')).toBe(3);
  });

  it('keeps counting past the cap without allowing more redirects', () => {
    links().create({ destinationUrl: 'https://a.example', slug: 'cap', maxClicks: 1 });
    expect(resolveShortLink(db, 'cap', null).kind).toBe('redirect');
    expect(resolveShortLink(db, 'cap', null).kind).toBe('gone');
  });
});

describe('cap boundary under concurrency', () => {
  it('exactly one of many simultaneous final-slot clicks wins', async () => {
    links().create({ destinationUrl: 'https://a.example', slug: 'last', maxClicks: 1 });

    const attempts = Array.from({ length: 20 }, () =>
      Promise.resolve().then(() => resolveShortLink(db, 'last', 'https://ref.example')),
    );
    const results = await Promise.all(attempts);

    const redirects = results.filter((r) => r.kind === 'redirect');
    const gone = results.filter((r) => r.kind === 'gone');
    expect(redirects).toHaveLength(1);
    expect(gone).toHaveLength(19);
    expect(clickCount('last')).toBe(1);
  });

  it('enforces the cap when two clicks race over the last slot', async () => {
    links().create({ destinationUrl: 'https://a.example', slug: 'race', maxClicks: 2 });
    db.prepare('UPDATE links SET clicks = 1 WHERE slug = ?').run('race'); // one slot left

    const [a, b] = await Promise.all([
      Promise.resolve().then(() => resolveShortLink(db, 'race', null)),
      Promise.resolve().then(() => resolveShortLink(db, 'race', null)),
    ]);
    const kinds = [a.kind, b.kind].sort();
    expect(kinds).toEqual(['gone', 'redirect']);
    expect(clickCount('race')).toBe(1);
  });
});