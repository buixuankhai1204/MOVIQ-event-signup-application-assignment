# Tasks: Seats — event signup with waitlist

Each task is one branch `task/1-seat-signup-waitlist/T<k>` cut from `epic/1-seat-signup-waitlist`,
merged back with `--no-ff` once it passes. Tests are part of each task and kept few: each one names the rule it protects, and most of the test effort goes to sign-up and the waitlist queue (T5). Max 8 tasks.
Model column: `haiku` for routine tasks (scaffold, plain screens), `sonnet` for tasks with concurrency, SQL, Redis or several layers.

## Plan

| ID | Title | Depends on | Wave | Size | Model | Status | Requirements | Diagram steps | Files (owned) | Skill | Verify | Test DB / Redis DB | Reviewers |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| T1 | Scaffold: TS backend, React web, compose (postgres, redis), scripts | — | 1 | M | haiku | pending | — | — | package.json, tsconfig.json, docker-compose.yml, vitest config, eslint config, src/index.ts, web/ | none | `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` | — | code-reviewer |
| T2 | Domain rules, ports, create-event and read use cases (search, event page, attendee pages, stream) | T1 | 2 | M | sonnet | pending | R1, R2, R3, R12, R17 | D1 (validate, insert, counter init as port calls), D5, D6 (use case side) | src/domain/**, src/usecase/ports.ts, src/usecase/createEvent.ts, src/usecase/getEvent.ts, src/usecase/searchEvents.ts, src/usecase/listAttendees.ts, src/usecase/streamUpdates.ts, tests/unit/** (except signUp, cancelSignUp) | testing | `npm run typecheck`, `npm test` | — | code-reviewer |
| T3 | Postgres repository, migrations, seed | T1, T2 | 3 | M | sonnet | pending | R2, R3, R6, R16, R19 | D1 (insert), D5 (queries) | db/migrations/**, db/seed.sql, scripts/migrate.ts, scripts/seed.ts, package.json (add `migrate` and `seed` scripts only), src/repository/pg/**, tests/integration/repository.test.ts | new-migration, testing | `npm run test:integration` | seats_test_T3 / — | code-reviewer, concurrency-reviewer |
| T4 | Redis adapters: seat counter, cache, publisher, subscriber | T1, T2 | 3 | S | sonnet | pending | R11, R12, R13, R14 | D1 (counter init), D6 (publish, subscribe), D7 | src/repository/redis/**, tests/integration/redis.test.ts | add-caching, testing | `npm run test:integration` | — / Redis db 4 | code-reviewer, security-reviewer |
| T5 | Sign-up and cancel with waitlist, promotion, publish and invalidate | T2, T3, T4 | 4 | M | sonnet | pending | R4, R5, R6, R7, R8, R9, R10, R11, R13, R14, R16, R17, R18 | D2, D3, D4, D7 | src/usecase/signUp.ts, src/usecase/cancelSignUp.ts, tests/unit/signUp.test.ts, tests/unit/cancelSignUp.test.ts, tests/integration/seats.concurrency.test.ts | review-concurrency, testing | `npm test`, `npm run test:integration` | seats_test_T5 / Redis db 5 | code-reviewer, concurrency-reviewer |
| T6 | HTTP API and SSE endpoint, cache and latency tests | T5 | 5 | M | sonnet | pending | R1, R2, R3, R4, R5, R6, R8, R11, R12, R15 (over HTTP) | D1–D6 (route arrows) | src/presentation/**, src/index.ts wiring, tests/integration/http.test.ts, tests/integration/readCache.test.ts | testing | `npm run typecheck`, `npm test`, `npm run test:integration` | seats_test_T6 / Redis db 6 | code-reviewer, security-reviewer |
| T7 | React: app shell, event list with search, create event | T6 | 6 | M | haiku | pending | R1, R2 (UI) | — | web/src/App.tsx, web/src/api/**, web/src/pages/EventList*, web/src/pages/CreateEvent* | none | `npm run typecheck --workspace web`, `npm test --workspace web`, `npm run build --workspace web` | — | code-reviewer |
| T8 | React: event page with SSE, sign-up, cancel; README | T7 | 7 | M | sonnet | pending | R3, R4, R5, R8, R9, R11 (UI) | D6 (client side) | web/src/App.tsx (add the event-page route), web/src/pages/EventPage*, web/src/hooks/useEventStream*, README.md | none | `npm run typecheck --workspace web`, `npm test --workspace web`, `npm run build --workspace web` | — | code-reviewer, security-reviewer |

Wave = 1 + the highest wave among its dependencies. Tasks with the same wave can run in parallel
if their "Files (owned)" do not overlap. T6 owns the `src/index.ts` wiring after T1 created it.

## Dependency flowchart

```mermaid
flowchart LR
  T1 --> T2
  T1 --> T3
  T1 --> T4
  T2 --> T5
  T3 --> T5
  T4 --> T5
  T5 --> T6
  T6 --> T7
  T7 --> T8
```

## Task details

### T1 — Scaffold

Acceptance: `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` exist and pass on
an empty suite; `npm run test:integration` exists; `docker compose up -d postgres redis` starts
both services; npm workspaces `.` and `web`, and the `web` workspace defines `typecheck`, `test`
and `build` scripts, and root `dev` runs API and web together. Vitest for tests. Out of scope: any product code.

### T2 — Domain, ports, create and read use cases

Domain: `Event`, `TicketArea`, `Attendee`, status and waitlist-position rules, validation (title,
future date, 1–100,000 capacity, unique area names, name and email shape). Ports in
`src/usecase/ports.ts`: `EventRepository`, `AttendeeRepository`, `UnitOfWork`, `SeatCounter`,
`ReadCache`, `UpdatePublisher`, `UpdateSubscriber`. Use cases: `createEvent` (D1), `searchEvents`,
`getEvent`, `listAttendees` (D5) and `streamUpdates` (D6), all against fakes. Unit tests (only two
files, about 5 tests): `createEvent` rejects capacity 0, a past date and duplicate area names;
`getEvent` still answers when the cache throws; `createEvent` also accepts a valid input and rejects
no areas (rows of one table-driven test). This task is the one planned
exception to one-layer-per-task: the read use cases are small and share the ports. Out of scope: SQL,
Redis, HTTP, sign-up and cancel.

### T3 — Postgres repository, migrations, seed

Migrations create the three tables and indexes from design.md, with `down` sections. The repository
implements the ports with parameterised SQL; the use case owns the transaction. `npm run migrate` applies
migrations; `npm run seed` loads 3 events (areas of 5, 500 and 10,000 seats, the largest with 200
attendees) so the R15 test has data to read. Integration tests (5): partial unique email index,
rollback leaves no row, area `FOR UPDATE` blocks a second transaction, waitlist order and position
by `seq` including after a waitlisted cancel (R16), and after `migrate` and `seed` the list returns
3 events and the largest area has 200 attendees (R19). Out of scope: Redis.

### T4 — Redis adapters

`SeatCounter` (atomic `INCR`/`DECR`, `SET NX` init, `EXISTS`), `ReadCache` (timeout 100 ms, TTL
jitter, fail open), `UpdatePublisher` and `UpdateSubscriber` (`PUBLISH`/`SUBSCRIBE`), keys built
only from validated UUIDs with the `{eventId}` hash tag. Integration tests against Redis db 4:
counter is atomic under 50 parallel `INCR`, cache fails open when Redis is stopped, a message
reaches two subscribers. Out of scope: use cases.

### T5 — Sign-up and cancel

`signUp` per D2, D3, D7 and `cancelSignUp` per D4. The seat decision is one `INCR`; every failure
after it calls `DECR`; slow paths take the area row lock; promotion hands over the seat without
touching the counter. After commit both delete the summary key and publish the update. Unit tests with
fakes are the main test effort of the epic (about 8, each named for its rule): the last seat confirms,
the next person waitlists at position 1 then 2 (R4, R5); a repository failure after the `INCR`
calls `DECR` (R14); cancelling a confirmed attendee promotes the earliest waitlisted person and
leaves the counter unchanged (R8); cancelling with an empty waitlist calls `DECR` (R9); cancelling a
waitlisted attendee promotes no one (R10); the published payload holds ids and counts only (R17).
Integration tests (5): 20 parallel sign-ups on capacity 5, then
concurrent cancels, then assert counter == confirmed count and waitlist positions 1..n (R7, R8,
R16); a sign-up racing a cancel is waitlisted (R18); a sign-up publishes a message and clears the
summary key (R11); a duplicate email returns a conflict and leaves the counter equal to the confirmed
count (R6); with the counter key deleted, the next sign-up is correct and the counter matches
Postgres (R13). Size: about 400 lines with tests; if the implementer reports more, split into
sign-up (R4–R7, R13, R14, R18) and cancel (R8–R10, R16). Out of scope: HTTP.

### T6 — HTTP API and SSE

Express routes exactly as in the Routes table: schema validation, generic error bodies with a
request id, `503` mapping for Redis-down, SSE through `streamUpdates` with heartbeat and clean-up
on client close. Integration tests with `supertest` (5): sign-up then cancel over HTTP; the read path on seeded
data: list in `starts_at` order, `q` narrows by title prefix, page 2 continues, and the event page
shows seats left, 3 attendees and the waitlist in order (R2, R3); Redis stopped still serves
`GET /api/events/:id` (R12); 200 sequential cache-hit reads on seeded data have p95 below 300 ms
(R15). Out of scope: React.

### T7 — React shell, list, create

App shell and routing, a typed API client, event list with title search and "load more", and the
create-event form with dynamic ticket-area rows and inline validation messages. No web tests. Out of scope: event page.

### T8 — React event page, README

Event page: details, areas with seats left, attendee and waitlist lists with load more, sign-up form
showing the confirmed or waitlisted position, cancel button using the stored attendee id, and an
`EventSource` that refetches on each message. One web test: the sign-up form shows "position 2" for a
waitlisted result. T8 also adds the event-page
route in `App.tsx`. No `dangerouslySetInnerHTML`. README: run with
`docker compose up` plus `npm run dev`, assumptions copied from epic.md, trade-offs, what is not
done, time spent, the `curl` timings, AI usage notes placeholder. Out of scope: E2E tests.

## Change log

- 2026-12-18: first draft.
- 2026-12-18: revision after the user's comments: added the Model column (haiku for T1 and T7, sonnet for the rest), cut tests to sign-up and waitlist focus (about 8 unit tests in T5, 5 in T2, integration 5 in T3, 3 in T4, 5 in T5, 5 in T6), product assumptions P1 to P7 added to epic.md.
- 2026-12-18: round 2: T3 and T4 now depend on T2 (waves recomputed, plan is 7 waves deep), exact IDs for T6, R17 owned by T5, `dev`/`migrate`/`seed` scripts owned, web test assertions named, R19 added.
- 2026-12-18: after spec review: folded read use cases into T2, split React into T7 and T8, added `UpdateSubscriber` port and `streamUpdates`, made R15 an integration assertion, split R8, R10, R11, added R16 to R18.
