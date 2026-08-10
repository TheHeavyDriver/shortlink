import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import type { Config } from '../config.js';
import { createLinksModule, findAvailableSlug, LinkError } from '../modules/links.js';
import { clicksPerDay } from '../modules/stats.js';
import { aiAvailable, suggestSlug, summarizeClicks } from '../ai.js';

export function apiRouter(config: Config, db: DatabaseSync): Router {
  const router = Router();
  const links = createLinksModule(db);

  /* ---------------------------------- helpers --------------------------------- */

  function sendError(
    res: import('express').Response,
    status: number,
    code: string,
    message: string,
    extra: Record<string, unknown> = {},
  ) {
    res.status(status).json({ error: { code, message, ...extra } });
  }

  function parseId(raw: string): number | null {
    const id = Number(raw);
    return Number.isInteger(id) && id > 0 ? id : null;
  }

  /* --------------------------------- AI status -------------------------------- */

  router.get('/ai', (_req, res) => {
    res.json({ available: aiAvailable(config) });
  });

  /* ------------------------------- create link -------------------------------- */

  router.post('/links', (req, res) => {
    try {
      const link = links.create({
        destinationUrl: req.body?.destinationUrl,
        slug: req.body?.slug,
        maxClicks: req.body?.maxClicks,
      });
      res.status(201).json(link);
    } catch (err) {
      if (err instanceof LinkError) {
        if (err.code === 'slug_taken') {
          sendError(res, 409, 'slug_taken', err.message, { slug: req.body?.slug, suggestion: err.suggestion });
          return;
        }
        sendError(res, 400, err.code, err.message);
        return;
      }
      throw err;
    }
  });

  /* ------------------------------ list links ---------------------------------- */

  router.get('/links', (req, res) => {
    const page = Number(req.query.page ?? 1);
    const pageSize = Number(req.query.pageSize ?? 20);
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    const result = links.list({ search, page, pageSize });
    res.json(result);
  });

  /* --------------------------- AI: suggest a slug ------------------------------ */

  router.post('/links/suggest-slug', async (req, res) => {
    if (!aiAvailable(config)) {
      sendError(res, 501, 'ai_unavailable', 'No AI key configured. Set AI_API_KEY in .env to enable suggestions.');
      return;
    }
    const destinationUrl = req.body?.destinationUrl;
    if (typeof destinationUrl !== 'string') {
      sendError(res, 400, 'validation', 'destinationUrl is required.');
      return;
    }
    const { slug, source } = await suggestSlug(config, destinationUrl);
    res.json({ slug: findAvailableSlug(db, slug), source });
  });

  /* -------------------------------- link detail ------------------------------- */

  router.get('/links/:id', (req, res) => {
    const id = parseId(req.params.id);
    if (id === null) {
      sendError(res, 400, 'validation', 'Link id must be a positive integer.');
      return;
    }
    const link = links.getById(id);
    if (!link) {
      sendError(res, 404, 'not_found', `Link ${id} does not exist.`);
      return;
    }
    res.json({ link, clicksPerDay: clicksPerDay(db, id, 7, config.statsTimezone) });
  });

  /* --------------------------- AI: 7-day summary ------------------------------- */

  router.post('/links/:id/summary', async (req, res) => {
    if (!aiAvailable(config)) {
      sendError(res, 501, 'ai_unavailable', 'No AI key configured. Set AI_API_KEY in .env to enable summaries.');
      return;
    }
    const id = parseId(req.params.id);
    if (id === null) {
      sendError(res, 400, 'validation', 'Link id must be a positive integer.');
      return;
    }
    const link = links.getById(id);
    if (!link) {
      sendError(res, 404, 'not_found', `Link ${id} does not exist.`);
      return;
    }
    const summary = await summarizeClicks(config, link, clicksPerDay(db, id, 7, config.statsTimezone));
    if (summary === null) {
      sendError(res, 502, 'ai_failed', 'The AI provider could not produce a summary. Try again in a moment.');
      return;
    }
    res.json({ summary });
  });

  /* ------------------------------ disable/enable ------------------------------- */

  router.patch('/links/:id', (req, res) => {
    const id = parseId(req.params.id);
    if (id === null) {
      sendError(res, 400, 'validation', 'Link id must be a positive integer.');
      return;
    }
    const enabled = req.body?.enabled;
    if (typeof enabled !== 'boolean') {
      sendError(res, 400, 'validation', 'Request body must include a boolean "enabled" field.');
      return;
    }
    const link = links.setEnabled(id, enabled);
    if (!link) {
      sendError(res, 404, 'not_found', `Link ${id} does not exist.`);
      return;
    }
    res.json(link);
  });

  /* --------------------------------- delete ----------------------------------- */

  router.delete('/links/:id', (req, res) => {
    const id = parseId(req.params.id);
    if (id === null) {
      sendError(res, 400, 'validation', 'Link id must be a positive integer.');
      return;
    }
    if (!links.remove(id)) {
      sendError(res, 404, 'not_found', `Link ${id} does not exist.`);
      return;
    }
    res.status(204).end();
  });

  return router;
}