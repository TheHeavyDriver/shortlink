import type { DatabaseSync } from 'node:sqlite';

export interface DayBucket {
  /** Local calendar date in the configured timezone, YYYY-MM-DD. */
  date: string;
  count: number;
}

/**
 * The offset of the given timezone (ms) at a given UTC instant.
 * Positive values are east of UTC (e.g. UTC+2 → +7_200_000).
 */
function tzOffsetAtMs(utcMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(utcMs));
  const map: Record<string, string> = {};
  for (const part of parts) map[part.type] = part.value;
  const hour = map.hour === '24' ? '00' : map.hour;
  const asUtc = Date.UTC(
    Number(map.year),
    Number(map.month) - 1,
    Number(map.day),
    Number(hour),
    Number(map.minute),
    Number(map.second),
  );
  return asUtc - utcMs;
}

/** UTC millisecond instant of local midnight for a calendar date in the zone. */
function localMidnightUtc(year: number, month: number, day: number, timeZone: string): number {
  const naive = Date.UTC(year, month - 1, day);
  // The tz offset at the naive instant is a good approximation of the offset at midnight.
  return naive - tzOffsetAtMs(naive, timeZone);
}

/** Calendar date (y, m, d) of `utcMs` in the given timezone. */
function calendarDate(utcMs: number, timeZone: string): { y: number; m: number; d: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(utcMs));
  const map: Record<string, string> = {};
  for (const part of parts) map[part.type] = part.value;
  return { y: Number(map.year), m: Number(map.month), d: Number(map.day) };
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Click counts per local calendar day for the trailing `days` days (including today).
 * Timestamps are stored in UTC and bucketed in `timeZone` so daily reports are
 * consistent; `STATS_TIMEZONE` overrides the default of server-local time.
 *
 * `now` is injectable to make tests deterministic.
 */
export function clicksPerDay(
  db: DatabaseSync,
  linkId: number,
  days = 7,
  timeZone = 'UTC',
  now: Date = new Date(),
): DayBucket[] {
  const today = calendarDate(now.getTime(), timeZone);

  // Boundary UTC instants for the local midnights, oldest first.
  const boundaries: number[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const instant = new Date(Date.UTC(today.y, today.m - 1, today.d - i));
    const day = {
      y: instant.getUTCFullYear(),
      m: instant.getUTCMonth() + 1,
      d: instant.getUTCDate(),
    };
    boundaries.push(localMidnightUtc(day.y, day.m, day.d, timeZone));
  }

  const oldestIso = new Date(boundaries[0]).toISOString();
  const rows = db
    .prepare('SELECT clicked_at FROM clicks WHERE link_id = ? AND clicked_at >= ?')
    .all(linkId, oldestIso) as { clicked_at: string }[];

  const buckets: DayBucket[] = boundaries.map((start, i) => {
    const end = i + 1 < boundaries.length ? boundaries[i + 1] : Number.POSITIVE_INFINITY;
    // Label buckets with the *local* calendar date of the boundary instant — for a
    // non-UTC timezone that is not the UTC date of the instant (e.g. Berlin's
    // 2026-08-08 starts at 2026-08-07T22:00:00Z).
    const { y, m, d } = calendarDate(start, timeZone);
    const date = `${y}-${pad(m)}-${pad(d)}`;
    let count = 0;
    for (const row of rows) {
      const t = Date.parse(row.clicked_at);
      if (t >= start && t < end) count++;
    }
    return { date, count };
  });

  return buckets;
}