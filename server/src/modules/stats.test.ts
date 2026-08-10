import { describe, expect, it, beforeEach } from 'vitest';
import { openDatabase } from '../db.js';
import { createLinksModule } from './links.js';
import { clicksPerDay } from './stats.js';

let db: ReturnType<typeof openDatabase>;

beforeEach(() => {
  db = openDatabase(':memory:');
});

/** Seed a link and a click at a specific UTC instant (ISO string). */
function seedLink(slug = 's') {
  const link = createLinksModule(db).create({ destinationUrl: 'https://a.example', slug });
  return link;
}

function insertClick(linkId: number, iso: string) {
  db.prepare('INSERT INTO clicks (link_id, referrer, clicked_at) VALUES (?, NULL, ?)').run(linkId, iso);
}

const FIXED_NOW = new Date('2026-08-10T12:00:00Z'); // midday UTC — date is unambiguous everywhere

describe('clicksPerDay', () => {
  it('returns the last 7 days with zero counts when there are no clicks', () => {
    const link = seedLink();
    const buckets = clicksPerDay(db, link.id, 7, 'UTC', FIXED_NOW);
    expect(buckets).toHaveLength(7);
    expect(buckets.map((b) => b.date)).toEqual([
      '2026-08-04', '2026-08-05', '2026-08-06', '2026-08-07',
      '2026-08-08', '2026-08-09', '2026-08-10',
    ]);
    expect(buckets.every((b) => b.count === 0)).toBe(true);
  });

  it('buckets clicks by UTC day', () => {
    const link = seedLink();
    insertClick(link.id, '2026-08-06T23:59:59.999Z');
    insertClick(link.id, '2026-08-07T00:00:00.000Z');
    insertClick(link.id, '2026-08-07T14:30:00.000Z');
    insertClick(link.id, '2026-08-10T09:00:00.000Z');
    insertClick(link.id, '2026-08-03T23:00:00.000Z'); // outside window — ignored

    const buckets = clicksPerDay(db, link.id, 7, 'UTC', FIXED_NOW);
    const byDate = Object.fromEntries(buckets.map((b) => [b.date, b.count]));
    expect(byDate['2026-08-06']).toBe(1);
    expect(byDate['2026-08-07']).toBe(2);
    expect(byDate['2026-08-10']).toBe(1);
    expect(Object.values(byDate).reduce((a, b) => a + b, 0)).toBe(4);
  });

  it('buckets by local calendar day in a non-UTC timezone', () => {
    const link = seedLink();
    // 2026-08-06T23:30:00Z — UTC day 08-06, but in UTC+2 it is 08-07 01:30 local.
    insertClick(link.id, '2026-08-06T23:30:00.000Z');
    // 2026-08-07T23:30:00Z — UTC day 08-07, local 08-08.
    insertClick(link.id, '2026-08-07T23:30:00.000Z');

    const utc = Object.fromEntries(clicksPerDay(db, link.id, 7, 'UTC', FIXED_NOW).map((b) => [b.date, b.count]));
    expect(utc['2026-08-06']).toBe(1);
    expect(utc['2026-08-07']).toBe(1);

    const berlin = Object.fromEntries(
      clicksPerDay(db, link.id, 7, 'Europe/Berlin', FIXED_NOW).map((b) => [b.date, b.count]),
    );
    expect(berlin['2026-08-07']).toBe(1); // first click appears on the next local day
    expect(berlin['2026-08-08']).toBe(1);
    expect(berlin['2026-08-06']).toBe(0);
  });

  it('only counts clicks for the given link', () => {
    const a = seedLink('a');
    const b = seedLink('b');
    insertClick(a.id, '2026-08-10T09:00:00.000Z');
    insertClick(b.id, '2026-08-10T10:00:00.000Z');
    const forA = clicksPerDay(db, a.id, 7, 'UTC', FIXED_NOW).find((x) => x.date === '2026-08-10')!;
    expect(forA.count).toBe(1);
  });

  it('produces stable labels for a western timezone (negative offset)', () => {
    const link = seedLink();
    insertClick(link.id, '2026-08-10T05:30:00.000Z'); // 2026-08-10 01:30 in America/New_York
    const ny = Object.fromEntries(
      clicksPerDay(db, link.id, 7, 'America/New_York', FIXED_NOW).map((b) => [b.date, b.count]),
    );
    expect(ny['2026-08-10']).toBe(1);
    expect(clicksPerDay(db, link.id, 7, 'America/New_York', FIXED_NOW)).toHaveLength(7);
  });
});