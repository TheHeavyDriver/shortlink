import type { Config } from './config.js';
import { slugify } from './modules/links.js';
import type { DayBucket } from './modules/stats.js';
import type { Link } from './modules/links.js';

/**
 * Bonus AI feature — entirely optional.
 *
 * - Server-side key from the environment (committed `.env.example`).
 * - Every function here degrades gracefully: callers must treat `null` as "not
 *   available/usable" and the app must behave identically with no key set.
 */

export function aiAvailable(config: Config): boolean {
  return Boolean(config.ai.apiKey);
}

/** Fetch the <title> of the destination page, server-side (no CORS problem). */
export async function fetchPageTitle(destinationUrl: string): Promise<string | null> {
  try {
    const res = await fetch(destinationUrl, {
      redirect: 'follow',
      signal: AbortSignal.timeout(5000),
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; ShortLinkManager/1.0)' },
    });
    if (!res.ok) return null;
    const html = await res.text();
    const match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
    if (!match) return null;
    return decodeEntities(match[1]).replace(/\s+/g, ' ').trim().slice(0, 200) || null;
  } catch {
    return null;
  }
}

function decodeEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
}

/**
 * Suggest a slug from the destination page's title.
 * Returns `{ slug, source }` where source is 'ai', 'fallback' (title slugs work without
 * a key, so a title alone never fails) or 'none'.
 */
export async function suggestSlug(
  config: Config,
  destinationUrl: string,
): Promise<{ slug: string; source: 'ai' | 'fallback' | 'none' }> {
  const title = await fetchPageTitle(destinationUrl);

  if (title && config.ai.apiKey) {
    const aiSlug = await chat(config, [
      'From the page title below, produce ONE short URL slug for it.',
      'Rules: lowercase letters, digits and hyphens only; no spaces or punctuation;',
      '4-40 characters; no trailing hyphen; no articles or filler words.',
      `Page title: "${title}"`,
      'Reply with only the slug, nothing else.',
    ].join('\n'));
    const sanitized = title ? (aiSlug ?? '').toLowerCase().trim().replace(/[^a-z0-9-]/g, '-' ) : '';
    const candidate = sanitized.replace(/^-+|-+$/g, '').replace(/-{2,}/g, '-').slice(0, 40);
    if (candidate.length >= 4) return { slug: candidate, source: 'ai' };
  }

  if (title) return { slug: slugify(title), source: 'fallback' };

  // No title fetchable (blocked page, down site...). Derive something from the URL path.
  try {
    const parsed = new URL(destinationUrl);
    const fromPath = slugify(parsed.pathname.replace(/\/$/, ''));
    if (parsed.hostname) return { slug: slugify(parsed.hostname.split('.')[0] ?? 'link'), source: 'fallback' };
    return { slug: fromPath || 'link', source: 'fallback' };
  } catch {
    return { slug: 'link', source: 'none' };
  }
}

/** Plain-English summary of the 7-day click data (requires an AI key). */
export async function summarizeClicks(
  config: Config,
  link: Link,
  buckets: DayBucket[],
): Promise<string | null> {
  if (!config.ai.apiKey) return null;
  const rows = buckets.map((b) => `${b.date}: ${b.count} clicks`).join('\n');
  const total = buckets.reduce((sum, b) => sum + b.count, 0);
  return chat(
    config,
    [
      'You are a marketing analytics assistant. Write 2-4 plain-English sentences',
      'summarizing the click data for a short link, for a non-technical marketer.',
      'Mention the total, notable daily peaks or drops, and whether the trend is',
      'improving or declining. If the link has a cap, note how close it is.',
      `Destination: ${link.destinationUrl}`,
      `Short slug: ${link.slug}`,
      `Click cap: ${link.maxClicks ?? 'none'}`,
      `Status: ${link.status}`,
      'Clicks per day (last 7 days):',
      rows,
      `Total: ${total}`,
    ].join('\n'),
  );
}

/**
 * Single LLM completion against OpenRouter or Google AI Studio.
 * Uses the `:free` model by default so the bonus works with a free key.
 * Returns null on any failure (network, auth, provider error) — never throws.
 */
async function chat(config: Config, prompt: string): Promise<string | null> {
  const { apiKey, provider, model } = config.ai;
  if (!apiKey) return null;
  try {
    if (provider === 'openrouter') {
      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: [{ role: 'user', content: prompt }],
          max_tokens: 300,
        }),
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        choices?: { message?: { content?: string } }[];
      };
      const text = data.choices?.[0]?.message?.content?.trim();
      return text && text.length > 0 ? text : null;
    }

    // Google AI Studio (Generative Language API)
    const url =
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}` +
      `:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens: 300 },
      }),
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('').trim();
    return text && text.length > 0 ? text : null;
  } catch {
    return null;
  }
}