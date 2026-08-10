import { describe, expect, it, beforeEach } from 'vitest';
import request from 'supertest';
import { openDatabase } from '../db.js';
import { createApp } from '../app.js';
import { loadConfig } from '../config.js';
import type { Config } from '../config.js';

let db: ReturnType<typeof openDatabase>;
let config: Config;
let app: ReturnType<typeof createApp>;

beforeEach(async () => {
  db = openDatabase(':memory:');
  config = loadConfig({ dbPath: ':memory:', ai: { apiKey: null, provider: 'openrouter', model: 'x' } });
  app = createApp({ config, db });
});

function createLink(body: Record<string, unknown>) {
  return request(app).post('/api/links').send(body);
}

describe('POST /api/links', () => {
  it('creates a link and returns 201 with the link', async () => {
    const res = await createLink({ destinationUrl: 'https://shop.example.com/sale?utm_source=email' });
    expect(res.status).toBe(201);
    expect(res.body.slug).toMatch(/^[A-Za-z0-9]{6}$/);
    expect(res.body.status).toBe('active');
  });

  it('returns 400 for an invalid URL', async () => {
    const res = await createLink({ destinationUrl: 'nope' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('validation');
  });

  it('returns 409 with a suggestion when the slug is taken', async () => {
    await createLink({ destinationUrl: 'https://a.example', slug: 'webinar' });
    const res = await createLink({ destinationUrl: 'https://b.example', slug: 'webinar' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('slug_taken');
    expect(res.body.error.suggestion).toBe('webinar-2');
  });

  it('returns 400 for invalid JSON bodies', async () => {
    const res = await request(app)
      .post('/api/links')
      .set('Content-Type', 'application/json')
      .send('{not json');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_json');
  });
});

describe('GET /api/links', () => {
  it('lists links with server-side search and pagination', async () => {
    for (let i = 0; i < 15; i++) await createLink({ destinationUrl: `https://example.com/item/${i}` });
    await createLink({ destinationUrl: 'https://unique.example.com', slug: 'needle' });

    const page2 = await request(app).get('/api/links?page=2&pageSize=10');
    expect(page2.status).toBe(200);
    expect(page2.body.items).toHaveLength(6);
    expect(page2.body.total).toBe(16);

    const search = await request(app).get('/api/links?search=needle');
    expect(search.body.total).toBe(1);
    expect(search.body.items[0].slug).toBe('needle');
  });
});

describe('GET /api/links/:id', () => {
  it('returns the link with 7 days of click data', async () => {
    const created = await createLink({ destinationUrl: 'https://a.example', slug: 'detail' });
    const res = await request(app).get(`/api/links/${created.body.id}`);
    expect(res.status).toBe(200);
    expect(res.body.link.slug).toBe('detail');
    expect(res.body.clicksPerDay).toHaveLength(7);
    expect(res.body.clicksPerDay[0]).toHaveProperty('date');
    expect(res.body.clicksPerDay[0]).toHaveProperty('count');
  });

  it('returns 404 for a missing link and 400 for a bad id', async () => {
    expect((await request(app).get('/api/links/999')).status).toBe(404);
    expect((await request(app).get('/api/links/abc')).status).toBe(400);
  });
});

describe('PATCH and DELETE /api/links/:id', () => {
  it('disables and re-enables a link', async () => {
    const created = await createLink({ destinationUrl: 'https://a.example' });
    const disabled = await request(app).patch(`/api/links/${created.body.id}`).send({ enabled: false });
    expect(disabled.status).toBe(200);
    expect(disabled.body.enabled).toBe(false);
    expect(disabled.body.status).toBe('disabled');

    const enabled = await request(app).patch(`/api/links/${created.body.id}`).send({ enabled: true });
    expect(enabled.body.status).toBe('active');
  });

  it('requires a boolean enabled field', async () => {
    const created = await createLink({ destinationUrl: 'https://a.example' });
    const res = await request(app).patch(`/api/links/${created.body.id}`).send({ enabled: 'yes' });
    expect(res.status).toBe(400);
  });

  it('deletes a link', async () => {
    const created = await createLink({ destinationUrl: 'https://a.example' });
    expect((await request(app).delete(`/api/links/${created.body.id}`)).status).toBe(204);
    expect((await request(app).get(`/api/links/${created.body.id}`)).status).toBe(404);
  });
});

describe('GET /r/:slug integration', () => {
  it('redirects and records the click with referrer', async () => {
    await createLink({ destinationUrl: 'https://blog.example.com/how-we-cut-build-time', slug: 'build-time' });
    const res = await request(app).get('/r/build-time').set('Referer', 'https://newsletter.example/x');
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('https://blog.example.com/how-we-cut-build-time');
    expect(res.headers['cache-control']).toBe('no-store');

    const clicks = db.prepare('SELECT referrer FROM clicks').all() as { referrer: string | null }[];
    expect(clicks).toHaveLength(1);
    expect(clicks[0].referrer).toBe('https://newsletter.example/x');
  });

  it('returns 410 after the cap is exhausted', async () => {
    await createLink({ destinationUrl: 'https://example.com/webinar', slug: 'webinar', maxClicks: 500 });
    const res = await request(app).get('/r/webinar');
    expect(res.status).toBe(302);
    // Simulate the cap being reached.
    db.prepare('UPDATE links SET clicks = 500 WHERE slug = ?').run('webinar');
    const after = await request(app).get('/r/webinar');
    expect(after.status).toBe(410);
    expect(after.headers['cache-control']).toBe('no-store');
  });

  it('returns 410 for a disabled link and 404 for an unknown slug', async () => {
    const created = await createLink({ destinationUrl: 'https://a.example', slug: 'gone' });
    await request(app).patch(`/api/links/${created.body.id}`).send({ enabled: false });
    expect((await request(app).get('/r/gone')).status).toBe(410);
    expect((await request(app).get('/r/unknown')).status).toBe(404);
  });
});

describe('AI endpoints without a key', () => {
  it('reports ai as unavailable and answers 501 on AI calls', async () => {
    expect((await request(app).get('/api/ai')).body).toEqual({ available: false });
    expect((await request(app).post('/api/links/suggest-slug').send({ destinationUrl: 'https://a.example' })).status).toBe(501);
    const created = await createLink({ destinationUrl: 'https://a.example' });
    expect((await request(app).post(`/api/links/${created.body.id}/summary`)).status).toBe(501);
  });
});