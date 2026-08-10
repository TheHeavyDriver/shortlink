# DECISIONS.md

The four deliberately-open choices from the spec, plus the tradeoff I'd revisit, what's
unfinished, and how AI was used. Each decision points at the code that implements it so
the live-extension interview can jump straight in.

## 1. Custom slug already taken → `409 Conflict` + a suggested alternative

**Decision:** Creating a link with a slug that already exists returns `409 Conflict`
with a clear message and a concrete suggestion derived from the same slug
(`webinar` → `webinar-2`, `webinar-3`, …). The create form shows the message inline and
pre-fills nothing — the user picks the suggestion or types their own.

**Why:** A silent overwrite would corrupt existing campaign history; a bare `409` with no
recovery path is annoying. The "same base + numeric suffix" suggestion is predictable and
almost always what a marketer wants, without any LLM round-trip. For auto-generated
slugs there is no conflict path at all — generation retries on collision
(`defaultSlug` tries up to 10 random slugs, then mixes in entropy).

**Where:** `server/src/modules/links.ts` — `findAvailableSlug` (suggestion), the
`slug_taken` `LinkError`; mapped to HTTP 409 in `server/src/routes/api.ts`.

## 2. Cap: checked before the redirect, decided atomically — one winner per slot

**Decision:** The cap check, the count increment, and the click-row insert happen in a
**single atomic database operation**, so the answer is always "before" the redirect
decision in a transactional sense, and racing last-slot clicks can never over-serve:

```
UPDATE links
SET clicks = clicks + 1
WHERE slug = ? AND enabled = 1 AND (max_clicks IS NULL OR clicks < max_clicks)
```

Only if that statement changed a row do we read back the link and issue the `302` (and
record the click with timestamp + referrer). If it changed nothing, the link is either
disabled or at its cap → `410 Gone`. The whole thing runs inside one
`BEGIN IMMEDIATE` transaction, which makes SQLite take a reserved write lock — so even
two requests arriving on the last remaining slot are serialized: exactly one gets the
redirect, the other gets 410.

**Consequence chosen deliberately:** the click that brings a link *exactly* to its cap
**is** the last successful redirect. A 500-cap webinar serves 500 visitors then goes 410.
(Personally I'd love a "leaving one buffer slot" mode, but exact-cap matches how the
marketing team described the cap.)

**Why this over a check-then-update or row-lock:** two separate statements (`SELECT` …
then `UPDATE`) have a check-and-increment race that is impossible to win correctly
without locking; a single conditional `UPDATE` is the shortest provably-safe form, and
it stays safe even if the app is later scaled to several processes (SQLite serializes
writers via the reserved lock at `BEGIN IMMEDIATE`).

**Where:** `server/src/modules/redirect.ts` — `resolveShortLink` (the small, deep,
atomic module). Proven in `server/src/modules/redirect.test.ts` by firing 20
simultaneous clicks at a one-slot link: exactly one `redirect`, 19× `gone`, one click
recorded.

## 3. Stats stay visible after the link is capped (or disabled)

**Decision:** Yes. Status is **derived**, not stored: `capped` when
`max_clicks` is set and `clicks >= max_clicks`; `disabled` when `enabled = 0`. Capping
or disabling only changes the redirect path (`410` instead of `302`); the list row,
detail view, and 7-day chart remain fully visible, and disabling keeps full history.

**Why:** A capped link is exactly the one a marketer most wants to inspect afterwards
("how close did we get, and when did it peak?"). Deleting that information where it
matters most would be worse than useless.

**Where:** `rowToLink` → `status` in `server/src/modules/links.ts`; 410/302 decision in
`resolveShortLink` (`server/src/modules/redirect.ts`); the UI carries status badges and
keeps stats rendered for capped links (`client/src/components/StatusBadge.tsx`,
`client/src/pages/DetailPage.tsx`).

## 4. Timezone for "clicks per day"

**Decision:** Click timestamps are stored in UTC (`toISOString()`). Daily buckets are
computed in the **server's local timezone** (the tool's single user runs it locally, so
"my morning" is the natural day boundary), overridable with a `STATS_TIMEZONE` env var
(any IANA zone, e.g. `Europe/Berlin`). Boundaries are computed with `Intl` by converting
each local midnight back to a UTC instant, so DST shifts don't smear a day into 23/25
hours.

**Why:** UTC-only buckets would put a 9am local campaign impression on the wrong
calendar day for the one person who reads the report; per-visitor timezones are
nonsense for a single-user internal tool. Storing UTC keeps the raw data unambiguous
and makes re-bucketing (or switching zones later) trivial.

**Where:** `server/src/modules/stats.ts` — `clicksPerDay(db, linkId, days, timeZone)`;
config in `server/src/config.ts` (`statsTimezone`); wired in
`server/src/routes/api.ts` detail endpoint. `stats.test.ts` covers non-UTC bucketing
and day boundaries.

---

## Tradeoff I'd revisit with more time

**Stats aggregation is done in JS, not SQL.** `clicksPerDay` pulls the last 7 days of
click rows into memory and buckets them in the server process. That was the right call
for timezone correctness (SQLite has no IANA timezone support, so a SQL `GROUP BY`
would either use UTC or hardcode an offset) and for clarity — the bucketing reads like
the spec. But it will not scale past ~tens of thousands of clicks per link without
becoming the hot spot, and it doesn't stream.

With more time I'd move bucketing behind an `Aggregator` interface: keep the
JS/`Intl` implementation as the reference, add a precomputed `clicks_by_day` table
(written at redirect time in the same transaction as the click, keyed by a
timezone-safe day key) for O(7) reads, and let the README explain the switch. The live
-extension exercise is a perfect excuse to prove this — the Redirect/Click module makes
it trivial to add that write without touching the cap logic.

Smaller tradeoffs already accepted: hand-rolled SVG/CSS bars instead of a charting
library (dependency-free, fine for 7 bars); the 409 suggestion is deterministic
(`webinar-2`) rather than AI-flavored (predictable and free); stateless
`GET /r/:slug` consumes a click for every 302 including URL previewers/spam — revisit
if the team ever cares about bot traffic.

## Unfinished / known gaps

- **No real-key test of the AI bonus.** With no `AI_API_KEY` the app hides the AI
  affordances and everything is tested (501 responses, `{ available: false }`). The AI
  paths themselves are implemented but only exercised without a key — free models are
  rate-limited and flaky, and I didn't want a flaky external dependency in CI. If you
  set a key and hit an error, it degrades to the fallback slug (title-based) or a clear
  "try again" message, never a broken page.
- **Referrer data is recorded but not surfaced in the UI** (PRD's out-of-scope list
  mentions this: no referrer breakdown, no UTM parsing, no exports — the raw rows are
  in the `clicks` table for a future extension).
- **No auth** — by design (single trusted local user); adding sessions later is
  possible without touching the core modules.
- **Dev vs production short-link URLs differ by port** (`:5173` via the Vite proxy in
  dev, single-port `:3000` in production) — both work; documented in README.
- **No screen recording** (the optional submission extra — happy to add one).

## How AI was used

- **The optional bonus feature is AI**, exactly as the spec allows: slug suggestions
  generated from the destination page's `<title>` via an LLM, and a plain-English
  summary of the 7-day click data. The key lives server-side in a committed
  `.env.example`; the app runs identically with no key (`server/src/ai.ts`,
  `client/src/AiContext.tsx`).
- **The build process itself was AI-assisted.** The roadmap, PRD, and this implementation
  were produced in a pairing loop with an AI coding agent (Claude): I wrote the product
  spec + roadmap, the assistant drafted the modules/tests/UI from them, and I reviewed
  each increment, ran the test suite, and fixed issues (e.g. esbuild/Vite issues around
  `node:sqlite`'s newer built-in typing, and aligning the UI's empty-cap field with the
  server's `maxClicks` normalization). All 41 tests pass, `npm run typecheck` and
  `npm run build` are clean, and the production mode was exercised end-to-end with real
  `curl` requests (create → 302 → 302 → 410, search, detail, SPA served from the same
  port).
- Anything the AI drafted is code I can read, explain, and extend in the follow-up —
  the atomic-redirect module especially was written to be explainable line by line.