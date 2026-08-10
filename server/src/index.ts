import { loadConfig, ensureDir } from './config.js';
import { openDatabase } from './db.js';
import { createApp } from './app.js';

const config = loadConfig();
const db = openDatabase(ensureDir(config.dbPath));
const app = createApp({ config, db });

const server = app.listen(config.port, config.host, () => {
  console.log(`Short Link Manager running at http://localhost:${config.port}`);
  if (!config.ai.apiKey) {
    console.log('AI bonus disabled (no AI_API_KEY set) — core features are unaffected.');
  }
});

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);