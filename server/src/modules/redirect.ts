import type { DatabaseSync } from 'node:sqlite';
import { nowIso, withImmediateTransaction } from '../db.js';

export type RedirectResult =
  | { kind: 'redirect'; destinationUrl: string }
  | { kind: 'gone' } // 410 — capped or disabled
  | { kind: 'not_found' }; // 404

interface LinkRowForRedirect {
  id: number;
  destination_url: string;
  enabled: number;
  max_clicks: number | null;
  clicks: number;
}

/**
 * Decide whether `slug` may redirect, and if so record the click — atomically.
 *
 * The cap check, the count increment, and the click-row insert all happen inside a
 * single `BEGIN IMMEDIATE` transaction, so two requests racing on the final remaining
 * slot can never both succeed: exactly one wins the redirect and the click, and the
 * other receives `gone` (410). SQLite serializes writers by taking a reserved lock at
 * `BEGIN IMMEDIATE`, which keeps the guarantee even across multiple processes.
 *
 * Consequence chosen deliberately: the click that brings a link exactly to its cap IS
 * the last successful redirect; every later click is 410.
 */
export function resolveShortLink(
  db: DatabaseSync,
  slug: string,
  referrer: string | null,
): RedirectResult {
  const updateStmt = db.prepare(`
    UPDATE links
    SET clicks = clicks + 1
    WHERE slug = ?
      AND enabled = 1
      AND (max_clicks IS NULL OR clicks < max_clicks)
  `);
  const selectStmt = db.prepare(`
    SELECT id, destination_url, enabled, max_clicks, clicks
    FROM links WHERE slug = ?
  `);
  const insertClickStmt = db.prepare(
    'INSERT INTO clicks (link_id, referrer, clicked_at) VALUES (?, ?, ?)',
  );

  return withImmediateTransaction(db, () => {
    const result = updateStmt.run(slug);
    if (result.changes === 0) {
      const row = selectStmt.get(slug) as unknown as LinkRowForRedirect | undefined;
      if (!row) return { kind: 'not_found' };
      // Either disabled, or the cap is already exhausted — both mean 410 Gone.
      return { kind: 'gone' };
    }
    const row = selectStmt.get(slug) as unknown as LinkRowForRedirect;
    insertClickStmt.run(row.id, referrer ?? null, nowIso());
    return { kind: 'redirect', destinationUrl: row.destination_url };
  });
}