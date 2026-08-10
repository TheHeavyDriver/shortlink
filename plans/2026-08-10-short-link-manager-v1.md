# Short Link Manager Roadmap

## Objective

Build the Short Link Manager take-home project (spec: description.md, PRD: PRD.md) from
an empty repository to a submittable, working local app within roughly five hours of
effort. The roadmap orders work so the highest-risk, hardest-to-reason-about logic — the
atomic redirect/cap module — is built, tested, and proven before UI work begins, and so
the repo is git-pushable as a series of working increments from the first commit. The
optional AI bonus is explicitly last and strictly optional, so a missing key or a
time-overrun never endangers the core deliverable. Outcome: a single-port app with link
creation, redirected tracking with 410 on cap/disable, server-side search and
pagination, seven-day click stats, README.md, and DECISIONS.md, with tests around the
cap-boundary concurrency behavior.

## Implementation Plan

### Phase 0 — Repository and project scaffold (30 minutes)

- [ ] 1. Initialize a git repo and scaffold the single-package TypeScript project with separate Express backend and React frontend source trees, with one install command and one run command.
- [ ] 2. Wire up SQLite with the links and clicks schemas defining destination URL, slug, click cap, enabled flag, click count, and per-click timestamp plus referrer columns.
- [ ] 3. Commit an .env.example with the optional AI key variable and a .gitignore covering node modules, build output, and the local database file.

### Phase 1 — Links domain module (45 minutes)

- [ ] 4. Build the Links module with create, lookup, list, disable, and delete operations, random base62 slug generation, custom slug validation, and a 409 plus suggested alternative for taken slugs.
- [ ] 5. Implement server-side search and pagination over links, matching the term against slug and destination URL and returning the matched total plus the requested page.

### Phase 2 — Redirect and click core module with concurrency tests (60 minutes)

- [ ] 6. Build the Redirect/Click module so cap checking, count incrementing, and click recording with timestamp and referrer execute in one atomic statement, making over-serving impossible.
- [ ] 7. Write Redirect/Click tests covering the 302 to the exact destination, 410 for capped and disabled links, 404 for unknown slugs, and a concurrent test proving exactly one winner on the final slot.

### Phase 3 — REST API layer (45 minutes)

- [ ] 8. Expose REST endpoints for creation, listing with search and pagination, detail, disable, and delete, mapping input errors, slug collisions, and link state to the HTTP codes agreed in PRD.md.
- [ ] 9. Add the short-link redirect route that delegates to the Redirect/Click module, recording the click with referrer before emitting the redirect response.
- [ ] 10. Write API tests against an in-memory SQLite instance covering creation successes and failures, search and pagination output, disable and delete, and redirect status per link state.

### Phase 4 — React UI (75 minutes)

- [ ] 11. Build the create form with destination URL, optional slug and click cap fields, inline validation errors, and a success state showing the generated short link for copying.
- [ ] 12. Build the list view with status badges for active, capped, and disabled links, click counts, and search plus pagination controls wired to the server-side parameters.
- [ ] 13. Build the detail view rendering the trailing seven days of click counts as a simple bar chart, with disable and delete actions for the selected link.
- [ ] 14. Wire React to the Express API so production serves the built frontend from the same port and development proxies to Vite, keeping the whole product on one local port.

### Phase 5 — Stats module, documentation, and polish (45 minutes)

- [ ] 15. Build the Stats module to bucket timestamps into daily counts for the last seven days, using UTC storage, local-time bucket boundaries, and an environment override.
- [ ] 16. Write README.md and DECISIONS.md covering the four design answers, atomic cap behavior, post-cap stats visibility, timezone choice, AI usage, and a clone-to-running guide.
- [ ] 17. Run the full test suite, exercise every flow end to end against the real server, fix anything found, and commit each fix as a clear working increment.

### Phase 6 — Optional AI bonus (45 minutes, stretch only)

- [ ] 18. Add the optional AI feature — slug suggestions from the destination page title or a plain-English seven-day summary — reading the key from a server-side environment variable.
- [ ] 19. Handle missing keys, API errors, and timeouts in the bonus feature by degrading gracefully and hiding the AI affordance when unavailable.

## Verification Criteria

- The full test suite passes, including the concurrency test proving that two simultaneous clicks on the final remaining slot yield exactly one successful redirect and one 410.
- Visiting a newly created short link returns a 302 pointing at the exact destination URL and inserts exactly one click row carrying the timestamp and referrer for that slug.
- A link created with a cap of 500 redirects for its first 500 visits and returns 410 from visit 501 onward, while its list row and detail chart remain visible with final counts intact.
- Creating a second link with an already-taken custom slug returns 409 with a suggested alternative, and the original link is unaffected.
- The create form, the list view with working search and pagination, and the detail view with a seven-day chart all function end to end against the real server on one local port.
- A fresh clone of the repository reaches a running, usable app in under five minutes by following README.md, and DECISIONS.md documents all four required decisions plus how AI was used.
- With no API key set, the application still performs every core feature and the AI affordance is hidden or gracefully disabled without errors.

## Potential Risks and Mitigations

1. **Race conditions on the click cap boundary cause over-serving** — two people clicking the last remaining slot could both get redirected if the check and increment are separate operations.
   Mitigation: enforce the cap in a single atomic database statement so only one request can claim the final click, and prove it with a concurrent test before any UI work begins.

2. **Scope creep or a stalled dependency pushes the build past the five-hour budget.**
   Mitigation: build strictly in the roadmap order with the core app complete by the end of Phase 5; the AI bonus is the only stretch item and is cut first if time runs short.

3. **The optional LLM integration breaks the core experience** if the key is missing, the provider is down, or the free model is rate-limited.
   Mitigation: isolate the bonus behind a server-side key check with graceful degradation and hidden UI affordances, and verify the app works with no key set as a release gate.

4. **Frontend and backend drift apart on ports, response shapes, or validation rules during fast iteration.**
   Mitigation: settle the API contract in Phase 3, keep the dev proxy from Phase 4 task 14, and do the end-to-end walkthrough in Phase 5 against the real server rather than only mocked data.

5. **Timezone bucketing surprises (such as daylight-saving shifts) make seven-day charts inconsistent.**
   Mitigation: store timestamps in UTC, document the local-time bucketing default with an environment override, and cover bucket boundaries in the Stats module tests.

## Alternative Approaches

1. **Python FastAPI backend instead of Node and TypeScript**: comfortable and quick with Pydantic validation, but splits the codebase across two languages since the frontend is React and TypeScript is preferred; Node keeps one language and one toolchain.
2. **Postgres instead of SQLite**: stronger production credentials but requires a running database service, contradicting the zero-dependency local-only requirement; SQLite gives transactions and atomic statements with no setup.
3. **An ORM such as Prisma or TypeORM instead of direct SQL**: nicer migrations and type safety, but adds generation steps and complexity to a two-table schema; direct SQL keeps the deep module's atomic statement readable and explainable.
4. **A charting library such as Recharts instead of hand-rolled bars for the detail view**: prettier output for slightly more dependency weight; hand-rolled bars keep the seven-day chart small, fast, and dependency-light.
5. **Pessimistic row locking for cap enforcement instead of a single atomic update**: explicit and portable across databases, but slower under concurrency and more code to explain; the atomic single-statement approach is simpler and sufficient for SQLite.
6. **Skipping the AI bonus entirely**: zero risk to the deliverable and costs nothing per the spec; included only as an optional stretch because it asks for nothing in return beyond documentation.