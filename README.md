# Shortlink — an internal short-link manager

Paste a long campaign URL, get a short link back, share it, and later see how it
performed. Built as an internal tool for a single trusted user running locally: no
auth, no deployment, one port.

- **Create links** — destination URL, optional custom slug (`/r/webinar`), optional
  click cap. Auto-generated short slugs (`/r/k7Bx9q`) when you don't pick one.
- **Redirect + track** — visiting `GET /r/:slug` redirects the visitor and records the
  click (timestamp + referrer). A link that hit its cap, or was disabled, returns
  **410 Gone** instead.
- **List** — search and pagination handled server-side; status and click counts at a glance.
- **Detail** — clicks per day for the last 7 days, disable/delete actions. Capped and
  disabled links keep their stats visible.
- **Bonus AI (optional)** — slug suggestions from the destination page's title and a
  plain-English summary of the 7-day click data. Works with zero configuration; lights
  up if you add a free AI key (see below).

## Quick start (under 5 minutes)

Requirements: **Node.js ≥ 24** (uses the built-in `node:sqlite` — no native builds,
no external services).

```bash
git clone <this-repo> shortlink
cd shortlink
npm install
npm run dev
```

- App UI: **http://localhost:5173** (Vite dev server, proxies `/api` and `/r` to the API)
- API + redirects: **http://localhost:3000**

> Your new short links look like `http://localhost:5173/r/webinar` in dev and
> `http://localhost:3000/r/webinar` in production mode — both work.

## Production mode (single port)

```bash
npm run build   # type-checks the server, builds the React app
npm start       # Express serves the API + built app on http://localhost:3000
```

## Tests

```bash
npm test        # 41 tests: links, redirect/cap concurrency, stats timezones, API
npm run typecheck
```

The most interesting test: 20 simultaneous clicks on the final remaining slot of a
capped link — exactly one redirect, 19× 410, one click recorded.

## Configuration (all optional)

Copy `.env.example` to `.env` only if you want the AI bonus.

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3000` | API/redirect port |
| `HOST` | `0.0.0.0` | Bind address |
| `DB_PATH` | `./data/links.db` | SQLite file |
| `STATS_TIMEZONE` | server-local | IANA zone used to bucket "clicks per day" |
| `AI_API_KEY` | _(unset)_ | Free key from [OpenRouter](https://openrouter.ai) (any `:free` model) or [Google AI Studio](https://aistudio.google.com/apikey) |
| `AI_PROVIDER` | `openrouter` | `openrouter` or `google` |
| `AI_MODEL` | `meta-llama/llama-3.1-8b-instruct:free` | Model id for your provider |

The app runs identically with no key set; the AI affordances simply hide.

## Tech stack

- **Backend**: Node.js + TypeScript + Express, SQLite via the built-in `node:sqlite`
- **Frontend**: React 18 + TypeScript + Vite (no UI framework — hand-rolled CSS)
- **Tests**: Vitest + Supertest against an in-memory SQLite database

## Project layout

```
server/src/
  config.ts         env + config loading
  db.ts             SQLite open/migrate + immediate-transaction helper
  modules/links.ts    Links CRUD, slugs, search/pagination
  modules/redirect.ts atomic cap check + click recording (the deep module)
  modules/stats.ts    7-day click buckets, timezone-aware
  ai.ts             optional provider-agnostic LLM helper
  routes/           API router + /r/:slug redirect router
  app.ts, index.ts  wiring + entrypoint
client/src/
  pages/            Home (create + list), Detail
  components/       CreateForm, LinkList, DayChart, StatusBadge
client/src/styles.css
plans/              roadmap used during development
PRD.md              product requirements
DECISIONS.md        design decisions, tradeoffs, AI usage
```

## API

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/api/links` | Create a link (`destinationUrl`, optional `slug`, `maxClicks`) → `201` / `400` / `409` (slug taken, with a suggestion) |
| `GET` | `/api/links?search=&page=&pageSize=` | List with server-side search + pagination |
| `GET` | `/api/links/:id` | Link + `clicksPerDay` (last 7 days) |
| `PATCH` | `/api/links/:id` | Disable/enable (`{ "enabled": false }`) |
| `DELETE` | `/api/links/:id` | Delete link + its click history |
| `GET` | `/r/:slug` | `302` to destination (records click) · `410` capped/disabled · `404` unknown |
| `GET` | `/api/ai` | `{ available }` — whether the AI bonus is configured |
| `POST` | `/api/links/suggest-slug` | AI slug suggestion from the page title |
| `POST` | `/api/links/:id/summary` | Plain-English summary of the 7-day data |

See `DECISIONS.md` for the reasoning behind every deliberately-open choice.