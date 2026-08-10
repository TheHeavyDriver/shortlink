import { describe, expect, it, beforeEach } from 'vitest';
import { openDatabase } from '../db.js';
import { createLinksModule, LinkError } from './links.js';

let db: ReturnType<typeof openDatabase>;

beforeEach(() => {
  db = openDatabase(':memory:');
});

const links = () => createLinksModule(db);

describe('create', () => {
  it('creates a link with a random slug when none is given', () => {
    const link = links().create({ destinationUrl: 'https://shop.example.com/sale?utm_source=email' });
    expect(link.slug).toMatch(/^[A-Za-z0-9]{6}$/);
    expect(link.status).toBe('active');
    expect(link.enabled).toBe(true);
    expect(link.clicks).toBe(0);
    expect(link.maxClicks).toBeNull();
    expect(link.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('creates a link with a custom slug and cap', () => {
    const link = links().create({ destinationUrl: 'https://example.com/webinar', slug: 'webinar', maxClicks: 500 });
    expect(link.slug).toBe('webinar');
    expect(link.maxClicks).toBe(500);
  });

  it('rejects an invalid destination URL with a validation error', () => {
    expect(() => links().create({ destinationUrl: 'not-a-url' })).toThrow(LinkError);
    expect(() => links().create({ destinationUrl: 'ftp://example.com/x' })).toThrow(/protocol/);
  });

  it('rejects an invalid slug', () => {
    expect(() => links().create({ destinationUrl: 'https://a.example', slug: 'has space!' })).toThrow(/may only contain/);
  });

  it('rejects a non-positive click cap', () => {
    expect(() => links().create({ destinationUrl: 'https://a.example', maxClicks: 0 })).toThrow(/positive/);
  });

  it('reports 409-style slug_taken with a suggestion for a duplicate custom slug', () => {
    const m = links();
    m.create({ destinationUrl: 'https://a.example', slug: 'webinar' });
    try {
      m.create({ destinationUrl: 'https://b.example', slug: 'webinar' });
      throw new Error('expected throw');
    } catch (err) {
      expect(err).toBeInstanceOf(LinkError);
      expect((err as LinkError).code).toBe('slug_taken');
      expect((err as LinkError).suggestion).toMatch(/^webinar-2$/);
    }
  });

  it('never generates a colliding random slug', () => {
    const m = links();
    m.create({ destinationUrl: 'https://a.example', slug: 'abc123' });
    // randomSlug may legitimately produce abc123 one day; ensure create retries rather than throwing
    const link = m.create({ destinationUrl: 'https://b.example' });
    expect(link.slug.length).toBeGreaterThan(0);
  });
});

describe('list (search + pagination)', () => {
  it('paginates and reports the true total', () => {
    const m = links();
    for (let i = 0; i < 25; i++) {
      m.create({ destinationUrl: `https://example.com/page/${i}` });
    }
    const page2 = m.list({ page: 2, pageSize: 10 });
    expect(page2.items).toHaveLength(10);
    expect(page2.total).toBe(25);
    expect(page2.page).toBe(2);
    expect(page2.pageSize).toBe(10);
  });

  it('searches against slug and destination URL', () => {
    const m = links();
    m.create({ destinationUrl: 'https://example.com/summer-sale', slug: 'summer26' });
    m.create({ destinationUrl: 'https://example.com/winter-sale', slug: 'winter26' });

    expect(m.list({ search: 'summer26' }).total).toBe(1);
    expect(m.list({ search: 'winter' }).total).toBe(1);
    expect(m.list({ search: 'summer-sale' }).total).toBe(1);
    expect(m.list({ search: 'nope' }).total).toBe(0);
  });

  it('treats LIKE wildcards in search as plain text', () => {
    const m = links();
    m.create({ destinationUrl: 'https://example.com/x', slug: 'plain' });
    expect(m.list({ search: '%' }).total).toBe(0);
  });
});

describe('enable/disable/delete and status derivation', () => {
  it('derives status: active → capped when clicks reach the cap', () => {
    const m = links();
    const link = m.create({ destinationUrl: 'https://a.example', slug: 'capme', maxClicks: 2 });
    const row = m.getBySlug('capme')!;
    db.prepare('UPDATE links SET clicks = 2 WHERE id = ?').run(link.id);
    expect(m.getById(link.id)!.status).toBe('capped');
    expect(row.id).toBe(link.id);
  });

  it('disables a link and re-enables it', () => {
    const m = links();
    const link = m.create({ destinationUrl: 'https://a.example' });
    const disabled = m.setEnabled(link.id, false)!;
    expect(disabled.enabled).toBe(false);
    expect(disabled.status).toBe('disabled');
    expect(m.setEnabled(link.id, true)!.status).toBe('active');
  });

  it('returns null for unknown ids', () => {
    expect(links().getById(999)).toBeNull();
    expect(links().setEnabled(999, false)).toBeNull();
    expect(links().remove(999)).toBe(false);
  });

  it('deletes a link and leaves no trace', () => {
    const m = links();
    const link = m.create({ destinationUrl: 'https://a.example' });
    expect(m.remove(link.id)).toBe(true);
    expect(m.getById(link.id)).toBeNull();
  });
});