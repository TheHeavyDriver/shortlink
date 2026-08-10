# PRD — Short Link Manager (Internal Marketing Tool)

## Problem Statement

The marketing team runs campaigns across newsletters, emails, and webinars. Campaign
URLs are long and ugly — stuffed with UTM parameters, deep-link paths, and query
strings — which makes them hard to paste into emails, hard to read, and hard to share
verbally ("go to that really long link in the email"). Traffic on some links must be
capped (e.g., a webinar registration page that only seats 500 attendees), and the team
needs to know, days later, which links actually performed.

Today this workflow is either manual (copy-pasting long URLs, eyeballing spreadsheets)
or reliant on third-party shorteners that don't track campaign-specific needs like
click caps and per-day performance. The team needs a small internal tool: paste a long
URL, get a short link back, and later check how those links performed.

## Solution

A locally-run internal web app (single trusted user, no auth, no deployment):

- **Create links** — paste a destination URL, optionally supply a custom slug (e.g.,
  `/r/webinar`) and/or a maximum click cap. Otherwise a short random slug is generated
  (e.g., `/r/k7Bx9q`).
- **Redirect + tracking** — visiting `GET /r/:slug` redirects the visitor to the
  destination and records the click (timestamp + referrer). A link that has hit its
  cap, or has been disabled, returns **410 Gone** instead of redirecting.
- **List view** — all links with status (active / capped / disabled) and click count;
  search and pagination handled server-side.
- **Detail view** — per-link click counts per day for the last 7 days.
- **Manage** — disable or delete any link.

The whole thing must clone-to-running in under 5 minutes with minimal setup.

The AI bonus is an optional stretch: slug suggestions from the destination page's
title, or a plain-English summary of the 7-day click data — driven by a free LLM API
key held in a server-side env var, with the app fully working when no key is set.

## User Stories

1. As a marketer, I want to create a short link from a long campaign URL so that I can
   share it in emails, newsletters, and webinars without pasting unwieldy URLs.
2. As a marketer, I want the system to auto-generate a short random slug when I don't
   specify one, so that link creation is a single paste-and-go action.
3. As a marketer, I want to optionally provide a custom readable slug (e.g.,
   `build-time`, `webinar`) so that links are recognizable at a glance.
4. As a marketer, I want to optionally set a maximum click cap on a link so that I can
   limit signups/registrations (e.g., a 500-seat webinar).
5. As a marketer, I want clear feedback when a custom slug is already taken so that I
   can pick a different one instead of silently creating a conflicting link.
6. As a marketer, I want validation when I enter an invalid destination URL so that I
   don't publish a broken short link.
7. As a visitor, I want to visit a short link and be redirected to the destination URL
   so that the link "just works" in my browser.
8. As a marketer, I want every click to be recorded with a timestamp and referrer so
   that I can analyze link performance later.
9. As a visitor, I want a capped or disabled link to return 410 Gone so that I clearly
   know the link is no longer usable rather than being silently misled.
10. As a marketer, I want a capped or disabled link to stop redirecting immediately so
    that I don't over-sell a limited event.
11. As a marketer, I want concurrent clicks on the cap's last slot to be handled safely
    (no over-serving) so that capacity limits are never exceeded.
12. As a marketer, I want to see a list of all my links with their status and click
    counts so that I can quickly scan campaign performance.
13. As a marketer, I want to search my links by destination URL or slug so that I can
    find a specific campaign without scrolling.
14. As a marketer, I want server-side pagination on the list so that the UI stays fast
    even with many links.
15. As a marketer, I want to see status-coded rows (active / capped / disabled) so that
    I can spot problems at a glance.
16. As a marketer, I want a detail view for a link showing clicks per day for the last
    7 days so that I can see daily traffic trends.
17. As a marketer, I want to disable a link so that I can stop traffic to it without
    losing its history.
18. As a marketer, I want to delete a link (and its history) entirely so that I can
    clean up links I no longer need.
19. As a marketer, I want to keep viewing statistics for a capped link so that I can
    still analyze its lifetime performance after it stops redirecting.
20. As a marketer, I want "clicks per day" to be bucketed in a predictable timezone so
    that daily reports mean the same thing every day.
21. As a developer, I want the app to run locally with a single command and no external
    services so that I can demo it in under 5 minutes.
22. As a developer, I want every design decision I made (slug collisions, cap timing,
    post-cap stats, timezone) documented in `DECISIONS.md` so that I can defend my
    choices in the follow-up interview.
23. As a developer, I want the cap logic to be a small, atomic, well-tested module so
    that I can confidently extend it live during the interview.
24. As a marketer (bonus), I want slug suggestions derived from the destination page's
    title so that custom slugs are both readable and cheap to invent.
25. As a marketer (bonus), I want a plain-English summary of the 7-day click data so
    that I can understand performance without reading a chart.
26. As a developer (bonus), I want the AI feature to degrade gracefully when no API key
    is set so that the core app always works.

## Implementation Decisions

### Stack & architecture

- **Backend:** Node.js + TypeScript, Express. Lightweight, fast to scaffold, and keeps
  a single language across the codebase.
- **Frontend:** React + TypeScript with Vite. Served by the Express app (static build)
  so the whole thing runs on one port (`localhost:3000`); Vite dev server proxies to
  Express during development.
- **Database:** SQLite (via `better-sqlite3`) — zero-config, file-backed, synchronous
  and transactional, ideal for a single-user local tool with no deployment. No external
  services required. Tests use an in-memory SQLite instance.
- One process, one port, one `npm install && npm run dev` to run.

### Modules (deep modules, testable in isolation)

1. **Links module** — persistence + rules for links: create, list (search + pagination),
   get, disable, delete. Encapsulates slug generation/uniqueness and status derivation
   (active / capped / disabled). Simple, stable interface.
2. **Redirect/Click module** — the atomically-safe core: given a slug, atomically record
   a click and decide redirect vs 410 in a single database operation. Hardest logic in
   the app lives here (concurrency on the cap boundary) — highest test priority.
3. **Stats module** — aggregates clicks into "per day for the last 7 days" for a link,
   bucketed in a single, predictable timezone.
4. **REST API layer** — thin HTTP surface over modules 1–3 (routes + validation + status
   codes). No business logic lives here.
5. **React UI** — pages: Create, List (search + pagination + status), Detail (7-day
   chart + management actions).
6. **AI assist (optional bonus)** — slug suggestion or 7-day summary calling a free LLM
   endpoint with server-side key; isolated so its absence never breaks the core app.

### Decisions on the "decide these yourself" items

1. **Custom slug already taken** → `409 Conflict` with a clear message plus a suggested
   alternative derived from the same slug (e.g., `webinar-2`). The create form surfaces
   this inline.
2. **Cap checked before or after redirect, and the last-slot race** → The increment and
   the redirect decision happen **in one atomic database operation**:
   `UPDATE links SET clicks = clicks + 1 WHERE slug = ? AND enabled = 1 AND (max_clicks IS NULL OR clicks < max_clicks)`,
   then **only if a row was updated** issue the 302 redirect. This means the cap is
   effectively checked *before* redirect decision, and two concurrent clicks on the last
   remaining slot are resolved by SQLite's atomic single-statement semantics — exactly
   one succeeds (the cap is never overserved). The winning click is the last successful
   redirect.
3. **Stats visible once capped** → Yes. A capped (or disabled) link only stops
   redirecting; its click counts, list row, and detail view remain fully visible. The
   link's status is derived: `capped` when `max_clicks` is set and `clicks >= max_clicks`.
4. **Timezone for clicks per day** → Timestamps are stored in UTC; daily buckets are
   grouped in the server's local timezone, overridable via a `STATS_TIMEZONE` env var
   (default: server-local). This matches the single-user local context and is documented
   in `DECISIONS.md`.

### API contract (draft)

- `POST /api/links` — `{ destinationUrl, slug?, maxClicks? }` →
  `201 { link }`, `400` on invalid URL/state, `409` on slug collision.
- `GET /api/links?search=&page=&pageSize=` → `{ items, total, page, pageSize }`.
- `GET /api/links/:id` → `{ link, clicksPerDay: [{ date, count }] }` (last 7 days).
- `PATCH /api/links/:id` — `{ enabled: false }` (disable) → `200 { link }`.
- `DELETE /api/links/:id` → `204`.
- `GET /r/:slug` → `302 Location: <destinationUrl>` + click recorded; `410` when
  capped/disabled; `404` for unknown slug.

### Validation rules

- Destination URL must be an absolute `http(s)` URL.
- Slug: optional, `[a-zA-Z0-9-_]`, max ~60 chars; auto-generated base62 slug otherwise.
- `maxClicks`: optional positive integer.

## Testing Decisions

- **Philosophy:** test external behavior only — HTTP status codes, redirect targets,
  recorded clicks, cap boundaries, search/pagination output — not implementation
  internals. This keeps tests meaningful for a 5-hour build and resilient to refactors.
- **Redirect/Click module (the deep module) — primary test target.** Cover: redirect
  serves 302 to correct destination; click recorded with timestamp + referrer; link at
  cap returns 410 and records no further click; **two concurrent clicks on the last slot
  result in exactly one success and one 410** (exercise with parallel promises against
  in-memory SQLite); disabled links return 410; unknown slug returns 404.
- **API layer:** supertest-driven CRUD tests — create (incl. 400/409 paths), search +
  pagination correctness, disable, delete, detail with 7-day buckets.
- **Stats module:** given seeded click timestamps across multiple days/timezones, verify
  bucket boundaries (including DST-adjacent dates if cheap).
- Prior art: standard Vitest + supertest patterns against an in-memory SQLite database;
  no existing test infrastructure in the repo to match.

## Out of Scope

- Authentication, multi-user, roles, or API keys for users (single trusted local user).
- Deployment, hosting, domains, or custom domain mapping for short links.
- Analytics beyond the 7-day clicks-per-day view (no referrer breakdown UI, no UTM
  parsing, no exports).
- QR codes, link expiry dates, bulk import/export, or edit-after-create of destination
  URL / slug.
- Rate limiting or bot protection.
- The AI bonus feature — optional; not required for the core deliverable.
- Anything beyond the 5-hour scope; incomplete-but-documented beats broken-and-unmentioned.

## Further Notes

- Deliverables in the repo: `README.md` (clone → running in under 5 minutes),
  `DECISIONS.md` (the four decision answers + one tradeoff to revisit + what's
  unfinished + how AI was used), optional short screen recording.
- Commit as you go; expect a 20-minute live extension exercise afterward — the
  Redirect/Click module's atomic design is specifically meant to make that extension
  safe and explainable.
- AI usage note: if the bonus feature is built, the API key stays server-side in an env
  var with a committed `.env.example`, and the app must run correctly with no key set.