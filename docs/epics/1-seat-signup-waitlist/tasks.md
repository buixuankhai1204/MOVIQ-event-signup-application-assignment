# Tasks: Seats — event signup with waitlist

Each task is one branch `task/1-seat-signup-waitlist/T<k>` cut from `epic/1-seat-signup-waitlist`,
merged back with `--no-ff` once it passes. Tests are part of each task and kept few: each one names
the rule it protects, and most of the test effort goes to sign-up and the waitlist queue (T5). Max 8
tasks.
Model column: `haiku` for routine tasks (scaffold, plain screens), `sonnet` for tasks with
concurrency, SQL, Redis or several layers.

## Plan

| ID | Title | Depends on | Wave | Size | Model | Status | Requirements | Diagram steps | Files (owned) | Skill | Verify | Test DB / Redis DB | Reviewers |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| T1 | Scaffold: TS backend, React web, compose (postgres, redis), scripts | — | 1 | M | haiku | merged | — | — | package.json, tsconfig.json, docker-compose.yml, .env.example, vitest config, eslint config, src/index.ts, web/ | none | `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` | — | code-reviewer |
| T2 | Domain rules, ports, create-event and read use cases (search, event page, attendee pages, stream) | T1 | 2 | M | sonnet | merged | R1, R2, R3, R13, R17 | D1 (validate, insert, counter init as port calls), D5, D6 (use case side) | src/domain/**, src/usecase/ports.ts, src/usecase/createEvent.ts, src/usecase/getEvent.ts, src/usecase/searchEvents.ts, src/usecase/listAttendees.ts, src/usecase/streamUpdates.ts, tests/unit/createEvent.test.ts, tests/unit/getEvent.test.ts | testing | `npm run typecheck`, `npm test` | — | code-reviewer |
| T3 | Postgres repository, migrations, seed | T1, T2 | 3 | M | sonnet | merged | R2, R3, R6, R11, R19 | D1 (insert), D5 (queries) | db/migrations/**, db/seed.sql, scripts/migrate.mjs, scripts/seed.mjs, package.json (add `migrate` and `seed` scripts only), src/repository/pg/**, tests/integration/repository.test.ts | new-migration, testing | `npm run test:integration` | seats_test_T3 / — | code-reviewer, concurrency-reviewer |
| T4 | Redis adapters: seat counter, cache, publisher, subscriber | T1, T2 | 3 | S | sonnet | merged | R12, R13, R14, R15 | D1 (counter init), D6 (publish, subscribe), D7 | src/repository/redis/**, tests/integration/redis.test.ts | add-caching, testing | `npm run test:integration` | — / Redis db 4 | code-reviewer, security-reviewer |
| T5 | Sign-up and cancel with waitlist, promotion, publish and invalidate | T2, T3, T4 | 4 | M | sonnet | merged | R4, R5, R6, R7, R8, R9, R10, R11, R12, R14, R15, R17, R18, R20, R21 | D2, D3, D4, D7 | src/usecase/signUp.ts, src/usecase/cancelSignUp.ts, tests/unit/signUp.test.ts, tests/unit/cancelSignUp.test.ts, tests/integration/seats.concurrency.test.ts | review-concurrency, testing | `npm test`, `npm run test:integration` | seats_test_T5 / Redis db 5 | code-reviewer, concurrency-reviewer |
| T6 | HTTP API, admin token, SSE endpoint | T5 | 5 | M | sonnet | merged | R1, R2, R3, R4, R5, R6, R8, R12, R13, R16, R20, R22 (over HTTP) | D1–D6 (route arrows) | src/presentation/**, src/index.ts wiring, tests/integration/http.test.ts | testing | `npm run typecheck`, `npm test`, `npm run test:integration` | seats_test_T6 / Redis db 6 | code-reviewer, security-reviewer |
| T7 | React: app shell, search with filters, admin create event | T6 | 6 | M | haiku | merged | R1, R2 (UI) | — | web/src/main.tsx (render App), web/src/App.tsx, web/src/api/**, web/src/pages/EventList*, web/src/pages/AdminCreateEvent* | none | `npm run typecheck --workspace web`, `npm run build --workspace web` | — | code-reviewer |
| T8 | React: event page with SSE, sign-up, cancel, README | T7 | 7 | M | sonnet | merged | R3, R4, R5, R8, R9, R12, R20 (UI) | D6 (client side) | web/src/App.tsx (add the event-page route), web/src/pages/EventPage*, web/src/hooks/useEventStream*, web/src/lib/mySignup*, README.md | none | `npm run typecheck --workspace web`, `npm test --workspace web`, `npm run build --workspace web` | — | code-reviewer, security-reviewer |
| T9 | Tailwind CSS professional UI/UX for every page | T8 | 8 | M | sonnet | in-progress | R1, R2, R3, R4, R5, R8, R9 (UI look only, behaviour unchanged) | — | web/package.json, package-lock.json, web/vite.config.ts, web/index.html, web/src/index.css, web/src/main.tsx, web/src/App.tsx, web/src/components/**, web/src/pages/** | none | `npm run typecheck --workspace web`, `npm test --workspace web`, `npm run build --workspace web`, `npm run lint` | — | code-reviewer |
| T10 | Four-container Docker setup (web, backend, Redis, Postgres) and one-command run in the README | T8 | 8 | M | sonnet | in-progress | R23 | — | Dockerfile, web/Dockerfile, web/nginx.conf, .dockerignore, docker-compose.yml, .env.example, README.md | none | `docker compose config`, `docker compose build`, then the README command on alternate ports with `curl` | — | code-reviewer, security-reviewer |

Wave = 1 + the highest wave among its dependencies. Tasks with the same wave can run in parallel
if their "Files (owned)" do not overlap. T6 owns the `src/index.ts` wiring after T1 created it.

## Dependency flowchart

```mermaid
flowchart LR
  T1 --> T2
  T1 --> T3
  T1 --> T4
  T2 --> T3
  T2 --> T4
  T2 --> T5
  T3 --> T5
  T4 --> T5
  T5 --> T6
  T6 --> T7
  T7 --> T8
  T8 --> T9
  T8 --> T10
```

## Task details

### T1 — Scaffold

Acceptance: `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` exist and pass on
an empty suite, `npm run test:integration` exists, and `docker compose up -d postgres redis` starts
both services. npm workspaces `.` and `web`, the `web` workspace defines `typecheck`, `test` and
`build` scripts, and root `dev` runs API and web together. `.env.example` lists `DATABASE_URL`,
`TEST_DATABASE_URL`, `REDIS_URL` and `ADMIN_TOKEN`. Vitest for tests. Out of scope: any product code.

### T2 — Domain, ports, create and read use cases

Domain: `Event`, `Attendee`, status and waitlist-position rules, validation (title, future date,
1–100,000 capacity, name and email shape, search filters). Ports in `src/usecase/ports.ts`:
`EventRepository`, `AttendeeRepository`, `UnitOfWork`, `SeatCounter`, `ReadCache`,
`UpdatePublisher`, `UpdateSubscriber`. Use cases: `createEvent` (D1), `searchEvents`, `getEvent`,
`listAttendees` (D5) and `streamUpdates` (D6), all against fakes. Unit tests (two files, about 5
tests): `createEvent` rejects capacity 0, a past date, and accepts a valid input (table-driven),
and `getEvent` still answers when the cache throws. This task is the one planned exception to
one-layer-per-task: the read use cases are small and share the ports. Out of scope: SQL, Redis,
HTTP, sign-up and cancel.

### T3 — Postgres repository, migrations, seed

Migrations create `events` (with the generated `title_tsv` and its GIN index) and `attendees` with
the constraints and indexes from design.md, with `down` sections. The repository implements the
ports with parameterised SQL (the search query builds its `tsquery` only from sanitised word
tokens) and the use case owns the transaction. `npm run migrate` applies migrations and
`npm run seed` loads the three events from epic.md A15 (a fan meeting with 20 of 50 confirmed, a
concert with 200 of 10,000 confirmed, and a sold-out fan meeting with 5 of 5 confirmed and 3
waitlisted). Integration tests (5): the unique email index also blocks a cancelled email, rollback
leaves no row, the event `FOR UPDATE` blocks a second transaction, waitlist order and positions by
`seq` including after a waitlisted cancel (R11), and after `migrate` and `seed` search returns 3
events, a title word and the `state` and date filters narrow them, page 2 continues, and the
sold-out event has 5 confirmed and 3 waitlisted (R2, R19). Out of scope: Redis.

### T4 — Redis adapters

`SeatCounter` (a Lua `tryTake(eventId, capacity)` that increments only while the value is below the
capacity and returns the new value or -1, plus `DECR`, `SET NX` init and `EXISTS`), `ReadCache`
(timeout 100 ms, TTL jitter, fail open), `UpdatePublisher` and `UpdateSubscriber`
(`PUBLISH`/`SUBSCRIBE`), keys built only from validated UUIDs with the `{eventId}` hash tag.
Integration tests against Redis db 4 (3): 50 parallel `tryTake` calls on capacity 10 succeed exactly
10 times and the counter ends at 10, the cache fails open when Redis is stopped, and a message
reaches two subscribers. Out of scope: use cases.

### T5 — Sign-up and cancel

`signUp` per D2, D3, D7 and `cancelSignUp` per D4. The seat decision is one `tryTake`, every failure
after a seat was taken calls `DECR`, slow paths take the event row lock, and promotion hands over
the seat without touching the counter. A cancelled person cannot sign up again, and cancel finds the
attendee by id, event and email together. After commit both delete the summary key and publish the
update. Unit tests with fakes are the main test effort of the epic (about 9, each named for its
rule): the last seat confirms and the next person waitlists at position 1 then 2 (R4, R5), a
repository failure after the seat was taken calls `DECR` (R15), a cancelled attendee cannot sign up
again (R6), cancelling a confirmed attendee promotes the earliest waitlisted person and leaves the
counter unchanged (R8), cancelling with an empty waitlist calls `DECR` (R9), cancelling a waitlisted
attendee promotes no one (R10), a wrong email on cancel is refused and nothing changes (R20), Redis
down fails both use cases without a write (R21), and the published payload holds ids and counts only
(R17). Integration tests (5): 20 parallel sign-ups on capacity 5, then concurrent cancels, then
assert counter == confirmed count and waitlist positions 1..n (R7, R8, R11), a sign-up queued behind
an open cancel transaction (a second connection holds the event lock until the sign-up is waiting)
is waitlisted once the cancel commits (R18), a sign-up publishes a message and clears the summary
key (R12), a duplicate email returns a conflict and leaves the counter equal to the confirmed count
(R6), and with the counter key deleted the next sign-up is correct and the counter matches Postgres
(R14). Size: about 400 lines with tests. The COMMIT-failure compensation in D4 is checked by
`concurrency-reviewer`, not by a test. If the implementer reports more lines, split into sign-up
(R4–R7, R14, R15, R18, R21) and cancel (R8–R11, R20). Out of scope: HTTP.

### T6 — HTTP API, admin token, SSE

Express routes exactly as in the Routes table: schema validation, the `X-Admin-Token` check on
`POST /api/events` (constant-time compare, 401 otherwise), generic error bodies with a request id,
`503` mapping for Redis-down, SSE through `streamUpdates` with heartbeat and clean-up on client
close. Integration tests with `supertest` (5): create event without the token gets 401 and writes
nothing (R22), sign-up then cancel over HTTP with a wrong email getting 404 first (R20), the event
page shows seats left, 3 attendees and the waitlist in order (R3), `GET /api/events/:id` still
returns 200 with Redis stopped (R13), and 200 sequential cache-hit reads on seeded data have p95
below 300 ms (R16). Out of scope: React.

### T9 — Tailwind UI

Add Tailwind CSS to the web workspace and restyle every page (event list with search and filters, event page, admin create) for a professional, responsive, accessible UI/UX, without changing behaviour, routes, API calls or the one web test. Expected: a header with brand and navigation, event cards in a responsive grid with date and capacity and a Full badge, a tidy filter bar, skeleton loading states, friendly empty and error states, an event page with a details card, a seats-left progress bar, a sign-up card (sticky on wide screens), confirmed list and numbered waitlist, success, warning and error banners with icons, live-region announcements for live updates, visible focus rings, readable contrast, reduced-motion respect, a clean admin token gate and form. Inline SVG icons, no icon or component library. Out of scope: backend, Docker, README.

### T10 — Docker, four containers, one command

`docker compose up --build` starts `web` (nginx serving the built React app, proxying `/api/` to the backend with HTTP/1.1, no buffering and a long read timeout so SSE works), `api` (multi-stage Node image, non-root, runs the migrations on start and the sample data when `SEED_ON_START=true`, waits for healthy Postgres and Redis), `postgres` (named volume, healthcheck) and `redis` (healthcheck). Host ports `WEB_PORT` (8080), `API_PORT` (3000), `POSTGRES_PORT` (5432) and `REDIS_PORT` (6379) are configurable. The web image is built with a same-origin API base (empty `VITE_API_BASE`). `docker compose up -d postgres redis` keeps working for local development. README: one command to run the whole app at the top, the URL, the admin token and how to change it, seeded data, how to stop (`docker compose down`, `-v` to drop data), and the development workflow kept below. Verification runs on an isolated project name and alternate ports so it does not touch other containers. Out of scope: production hardening, TLS, CI.

### T7 — React shell, search, admin create

App shell and routing, a typed API client, the event list with a search box (title), state filter
(upcoming, past, full), date-range inputs and "load more", and the admin page that asks for the
admin token (kept in `sessionStorage`) and posts the create-event form with inline validation
messages. No web tests. Out of scope: event page.

### T8 — React event page, README

Event page: details, seats left, waitlist length, attendee and waitlist lists with load more, a
sign-up form (name and email, no area choice) showing the confirmed or waitlisted position, and
"Cancel my spot" shown when `sessionStorage` holds an attendee id and email for the event (it posts
both). An `EventSource` refetches on each message. One web test: the sign-up form shows "position 2"
for a waitlisted result. T8 also adds the event-page route in `App.tsx`. No
`dangerouslySetInnerHTML`. README: run with `docker compose up` plus `npm run dev`, the admin token
setup, how to try the seeded sold-out event (cancel one confirmed attendee and watch the first
waitlisted person take the seat), assumptions copied from epic.md, trade-offs, what is not done,
time spent, the `curl` timings, AI usage notes placeholder. Out of scope: E2E tests.

## Change log

- 2026-12-18: run, user request in chat: T9 (Tailwind UI for every page) and T10 (four-container Docker setup and a one-command README run) added as the next tasks, both on Sonnet. They own disjoint files and run in parallel. T9 owns the web workspace and the lockfile (it adds tailwind), T10 owns the Dockerfiles, compose file and README. The 8-task cap is exceeded on the user's explicit request.

- 2026-12-18: run: T8 merged. The orchestrator did an in-browser pass (list, sold-out page, sign-up, live update in a second tab, promotion on cancel, cancel from the UI, 409 on re-signup) and found a stale position message, fixed by rewording. All tasks merged, epic moves to integrating.
- 2026-12-18: run: T7 also owns `web/src/main.tsx` (T1 left a placeholder that does not render the app).
- 2026-12-18: run: T6 merged. Smoke test found the SSE stream dead on the real server (subscriber connection inherited enableOfflineQueue false), fixed in T6 with its own subscriber client and a test through the production wiring. Not done and listed for the README: SSE connection cap, rate limiting, security headers (security review minors). `GET /api/events/:id/attendees` requires the `status` query parameter.
- 2026-12-18: run: T5 merged after three review rounds on the user's decision. Accepted known gap: a cancel whose Redis release is applied but whose reply is lost leaves the counter one seat low (one extra sign-up could be confirmed over capacity) until the key is next rebuilt. Also open and accepted: slow-path rebuild inside the outer transaction can leave a stale counter if the transaction rolls back (needs a lost key plus a free seat plus a waitlist), and a take whose reply is lost overstates the counter by one (safe). Written into epic.md A13 and to be copied into the README.
- 2026-12-18: run: `express`, `supertest` and their types added to the epic branch by the orchestrator for T6.
- 2026-12-18: run: T5 round 2 concurrency review: an error thrown at COMMIT in sign-up has an unknown outcome, so the counter key is deleted instead of giving the seat back (D2). The counter rebuild also promotes waitlisted people while a seat is free (D7). A13 documents the residual windows. T5 gets one more unit test for the ambiguous COMMIT.
- 2026-12-18: run, user approved: T5 concurrency review found three races (late give-back after a failed sign-up, undo-by-INCR after a failed cancel COMMIT, missing counter key oversell). Design D2, D3, D4, D7 and Concurrency updated (give-back hands the seat to the first waitlisted person, delete the counter key when a change cannot be confirmed, take script returns -2 for a missing key). T5 fix round also owns `src/repository/redis/seatCounter.ts`, the `tryTake` doc in `src/usecase/ports.ts` and the counter test in `tests/integration/redis.test.ts`; T5 gets one more integration test for the give-back race (6 instead of 5). Requirements unchanged.
- 2026-12-18: run: T3 scripts are `.mjs` (ESLint cannot parse `scripts/*.ts`), owned-files list updated.
- 2026-12-18: run: `pg` and `ioredis` added to the epic branch by the orchestrator (T1 omitted them and T3 and T4 do not own package.json). Task branches now get a PR into the epic branch, merged once clean (user request).
- 2026-12-18: first draft, then spec-review rounds 1 to 3 (read use cases folded into T2, React split
  into T7 and T8, T3 and T4 depend on T2, test proofs placed inside existing tests).
- 2026-12-18: spec review: atomic Lua `tryTake` replaces INCR-then-DECR (inflation race), R21 and R22 added, test notes for R12 and R18.
- 2026-12-18: user comments: ticket areas removed (capacity per event), admin token, cancel with
  id and email, full-text search with filters, seed with a sold-out event and waitlist, Model column
  (haiku for T1 and T7, sonnet for the rest), tests focused on sign-up and the waitlist queue (about
  8 unit tests in T5, 5 in T2, integration 5 in T3, 3 in T4, 5 in T5, 5 in T6, one web test in T8).
