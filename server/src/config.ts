import { resolve } from 'node:path';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export interface AiConfig {
  apiKey: string | null;
  provider: 'openrouter' | 'google';
  model: string;
}

export interface Config {
  port: number;
  host: string;
  /** SQLite file path, or ':memory:' for tests. */
  dbPath: string;
  /** IANA timezone used to bucket "clicks per day". Defaults to server-local. */
  statsTimezone: string;
  ai: AiConfig;
}

function loadEnvFile(): void {
  try {
    process.loadEnvFile(resolve(process.cwd(), '.env'));
  } catch {
    // No .env file — the app must work with nothing configured.
  }
}

export function loadConfig(overrides: Partial<Config> = {}): Config {
  loadEnvFile();
  const provider: AiConfig['provider'] = process.env.AI_PROVIDER === 'google' ? 'google' : 'openrouter';
  const defaultTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  return {
    port: Number(process.env.PORT ?? 3000),
    host: process.env.HOST ?? '0.0.0.0',
    dbPath: process.env.DB_PATH ?? resolve(process.cwd(), 'data', 'links.db'),
    statsTimezone: process.env.STATS_TIMEZONE || defaultTimezone,
    ai: {
      apiKey: process.env.AI_API_KEY?.trim() || null,
      provider,
      model:
        process.env.AI_MODEL ??
        (provider === 'google' ? 'gemini-1.5-flash' : 'meta-llama/llama-3.1-8b-instruct:free'),
    },
    ...overrides,
  };
}

/** Ensure the parent directory for a file path exists. */
export function ensureDir(filePath: string): string {
  if (filePath === ':memory:') return filePath;
  mkdirSync(dirname(filePath), { recursive: true });
  return filePath;
}