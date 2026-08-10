import express from 'express';
import type { ErrorRequestHandler, RequestHandler } from 'express';
import { existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { Config } from './config.js';
import { apiRouter } from './routes/api.js';
import { redirectRouter } from './routes/redirect.js';

export interface AppOptions {
  config: Config;
  db: DatabaseSync;
}

export function createApp({ config, db }: AppOptions): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json());

  // API + short-link redirects first — never shadowed by the SPA fallback.
  app.use('/api', apiRouter(config, db));
  app.use('/r', redirectRouter(db));

  // Serve the built React app if present, with an SPA fallback for client routes
  // (everything that is not the API or a short link).
  const distDir = resolve(process.cwd(), 'client', 'dist');
  if (existsSync(distDir)) {
    app.use(express.static(distDir));
    const fallback: RequestHandler = (req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api') || req.path.startsWith('/r/')) {
        next();
        return;
      }
      res.sendFile(join(distDir, 'index.html'));
    };
    app.use(fallback);
  }

  // 404 for unknown API/redirect routes.
  app.use((req, res) => {
    res.status(404).json({ error: { code: 'not_found', message: `No route for ${req.method} ${req.path}` } });
  });

  // JSON error handler.
  const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err?.type === 'entity.parse.failed') {
      res.status(400).json({ error: { code: 'invalid_json', message: 'Request body must be valid JSON.' } });
      return;
    }
    if (err?.status && err.status < 500) {
      res.status(err.status).json({ error: { code: 'bad_request', message: err.message } });
      return;
    }
    console.error(err);
    res.status(500).json({ error: { code: 'internal', message: 'Unexpected server error.' } });
  };
  app.use(errorHandler);

  return app;
}