import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { resolveShortLink } from '../modules/redirect.js';

/**
 * The short-link redirect surface. Visiting /r/:slug either redirects the visitor
 * (302), reports the link as exhausted or disabled (410), or is unknown (404).
 *
 * Every response is marked `Cache-Control: no-store`: a link's state can change
 * (re-enabled, cap reset via delete+recreate), and a stale cached 410 would keep
 * misreporting a link as gone long after it is usable again.
 */
export function redirectRouter(db: DatabaseSync): Router {
  const router = Router();

  router.get('/:slug', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const result = resolveShortLink(db, req.params.slug, req.get('referrer') ?? null);

    if (result.kind === 'redirect') {
      res.redirect(302, result.destinationUrl);
      return;
    }
    if (result.kind === 'gone') {
      res.status(410).type('text/plain').send('This short link has been disabled or has reached its click limit (410 Gone).');
      return;
    }
    res.status(404).type('text/plain').send('Short link not found.');
  });

  return router;
}