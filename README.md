# Seats: event signup with a waitlist

Seats is a small web app for entertainment events such as fan meetings and small concerts. An admin creates an event with one total capacity. Visitors search events, open an event page and sign up with a name and an email. The first sign-ups are confirmed. After the event is full, people join a waitlist. When a confirmed attendee cancels, the first person on the waitlist takes the seat in the same operation. The event page updates live. There is no payment, no seat choice and no area choice.

## What is in this README

- [How to set up and run the app](#run-the-whole-app-with-one-command): one command with Docker, plus the development setup.
- [The assumptions I made](#assumptions)
- [Key decisions and trade-offs, and why](#key-decisions-and-trade-offs): including why Redis sits in front of the database and what that costs.
- [What is not done, and what I would do next](#not-done-and-next-steps)
- [Roughly how long I spent](#time-spent)
- [AI usage notes](#ai-usage-notes) and the Part 1 answers (linked at the bottom).

## Run the whole app with one command

Requirements: Docker (with Compose). Nothing else.

```bash
docker compose up --build
```

This starts four containers: `web` (nginx serving the React app and proxying `/api/` to the backend, with the settings server-sent events need), `api` (the Node backend; it waits for Postgres and Redis to be healthy, runs the migrations and then starts), `postgres` (data in the named volume `pgdata`) and `redis`.

- App: http://localhost:8080 (the API is reached through it at http://localhost:8080/api)
- Admin page: http://localhost:8080/#/admin
- Admin token: `dev-admin-token` by default. This is a demo value: set your own before sharing the app, for example `ADMIN_TOKEN=my-secret docker compose up --build`.
- Sample data: the three sample events (including the sold-out one) are loaded on start because `SEED_ON_START` defaults to `true`. Set `SEED_ON_START=false` to start with no events.
- Stop: `docker compose down`. Use `docker compose down -v` to also delete the database data.
- Ports: change them with `WEB_PORT` (8080), `API_PORT` (3000), `POSTGRES_PORT` (5432) and `REDIS_PORT` (6379), for example `WEB_PORT=9000 docker compose up --build`. Everything, including the web port, is published on `127.0.0.1` only (set `WEB_BIND`, for example `WEB_BIND=0.0.0.0`, to reach it from other machines). The web build calls the API on the same origin, so no CORS setup is needed.

Local demo only: the default admin token, the Postgres login `seats` / `seats` and the `127.0.0.1` binding are demo defaults. To reach the app from other machines, change `WEB_BIND` and set a real `ADMIN_TOKEN` first. The web container runs nginx as a non-root user and sends security headers (CSP, `X-Frame-Options`, `nosniff`).

## Development setup (without the app containers)

Requirements: Node 22 and Docker. `docker compose up -d postgres redis` starts only the database and Redis.

```bash
docker compose up -d postgres redis
cp .env.example .env        # then set ADMIN_TOKEN to a value of your own
npm ci
npm run migrate
npm run seed
npm run dev
```

- Web: http://localhost:5173
- API: http://localhost:3000

Variables in `.env`: `DATABASE_URL`, `TEST_DATABASE_URL`, `REDIS_URL`, `ADMIN_TOKEN`, `WEB_ORIGIN` (CORS origin of the API), `SEED_ON_START`, and the host ports `WEB_PORT`, `API_PORT`, `POSTGRES_PORT`, `REDIS_PORT` used by `docker compose`. The web app reads the optional `VITE_API_BASE` (default `http://localhost:3000`).

## Tests

```bash
npm test                    # unit tests (API) with no database
npm run test:integration    # needs Postgres and Redis running
npm test --workspace web    # the web unit test
```

The integration tests use `TEST_DATABASE_URL` (default `postgres://seats:seats@localhost:5432/seats_test`; create that database first) and the Redis from `REDIS_URL`. They never use the development database.

## Try the sold-out event

The same steps work against the containers: use http://localhost:8080 for the page and for the API (`/api/...`) instead of ports 5173 and 3000.

The seed creates three events (A15). The sold-out fan meeting has the fixed id `00000000-0000-4000-8000-000000000003` (capacity 5, 5 confirmed, 3 waitlisted). Open http://localhost:5173/#/events/00000000-0000-4000-8000-000000000003 in two browser tabs. The confirmed attendees have the emails `holder1@example.com` to `holder5@example.com`; the waitlisted ones are `waiting1@example.com` to `waiting3@example.com`. Get a confirmed attendee id from the API (the list returns ids, the page shows names only):

```bash
curl 'http://localhost:3000/api/events/00000000-0000-4000-8000-000000000003/attendees?status=confirmed'
```

The first holder has id `00000000-0000-4003-8000-0000000003e9`. Cancel that holder:

```bash
curl -X POST http://localhost:3000/api/events/00000000-0000-4000-8000-000000000003/signups/00000000-0000-4003-8000-0000000003e9/cancel \
  -H 'Content-Type: application/json' -d '{"email":"holder1@example.com"}'
```

The first waitlisted person moves to the confirmed list, the waitlist positions shift, and both tabs update without a reload. Alternatively, sign up yourself on the page (you join the waitlist, and the page keeps your sign-up for this browser session); once you are confirmed, "Cancel my spot" appears.

## Create an event as admin

Set `ADMIN_TOKEN` in `.env` and restart `npm run dev`. Open http://localhost:5173/#/admin, enter the token, then fill in the title, a future start time and a capacity, and submit. The new event appears in the list at http://localhost:5173/#/.

## Latency (R16)

The check that cache-hit reads have a p95 under 300 ms is the integration test `tests/integration/http.test.ts` ("serves 200 sequential cache-hit reads with p95 below 300 ms").

TODO: the author pastes their own `curl -w "%{time_total}"` timings here.

## Assumptions

Product assumptions (from the brief):

- P1: Sign-up behavior (register, waitlist, cancel) for entertainment events, not booking: no payment, hold or checkout.
- P2: Each event can serve 10,000 seats.
- P3: Search answers in under 300 ms with high availability.
- P4: Sign-up is highly consistent: no oversell and no double promotion.
- P5: Read heavy (about 100 reads per write), high read throughput.
- P6: No specific seats: one capacity number per event.
- P7: Can scale to 100,000 seats per event (designed for, see A11).

Design assumptions:

- A1: No seat numbers and no ticket areas. One capacity, one seat counter, one waitlist per event.
- A2: No user accounts. Only an admin can create events, with a shared token in `X-Admin-Token` (`ADMIN_TOKEN`); the admin page keeps it in `sessionStorage`. An attendee is identified by email within an event, one sign-up per email. A cancelled attendee cannot sign up again for that event.
- A3: One waitlist per event, ordered by sign-up time with a database sequence as tie-break.
- A4: Cancel needs the attendee id and the email, and both must belong to the same sign-up; a mismatch is a 404. The browser keeps them in `sessionStorage` after sign-up. Lists show names only.
- A5: Postgres is the source of truth. The Redis counter `seats:{eventId}:taken` equals the confirmed count and is the fast admission gate: one atomic Lua script increments only while below capacity and returns the new value or -1. The counter is rebuilt from Postgres when missing.
- A6: Redis down means sign-up, and a cancel that has to free a seat, return 503 (fail closed). Reads fail open to Postgres. Cancelling a waitlisted spot, or a cancel that promotes someone, does not touch the counter and still works.
- A7: Sign-up writes to Postgres synchronously. No queue or broker.
- A8: SSE pushes counts only (seats left, waitlist length). The browser refetches the lists, so no names or emails travel on the stream. Fan-out across API instances uses Redis pub/sub. `Last-Event-ID` replay is not built; a reconnecting client refetches.
- A9: The event summary is cached in Redis for 15 s and search results for 30 s, each with jitter. The summary is deleted after each commit that changes it, so it is stale for up to 15 s only if that delete fails. Search can lag by up to 30 s and never shows exact seats left. Attendee lists are paginated from Postgres and not cached (personal data).
- A10: Search is Postgres full-text search on the title (`tsvector`, GIN index, `simple` configuration, prefix matching). Filters: `state` (`upcoming`, `past`, `full` meaning someone is on the waitlist) and a `from`/`to` date range. Keyset pagination ordered by start time. No typo tolerance or ranking.
- A11: The seat decision is O(1) (one atomic Lua script on the Redis counter) and independent of capacity; lists are paginated; Redis keys carry the event id in a hash tag for a future cluster. 100,000 seats is designed for, not load-tested.
- A12: Dates are stored in UTC and shown in the browser's time zone. A past date is rejected on creation.
- A13: Counter reconciliation is not built. If Redis loses data while a sign-up sits between its `INCR` and its commit, the rebuilt counter can briefly undercount by the in-flight sign-ups. The rebuild runs under the event row lock to keep that window small, and the same small window exists after any counter key deletion (a failed COMMIT, give-back or cancel). A cancel that fails after its release can leave the counter one seat low until the key is rebuilt. Known gaps accepted after review: (a) a cancel whose Redis release is applied but whose reply is lost leaves the counter one seat low until the next rebuild, so one extra sign-up could be confirmed over capacity; (b) a slow-path rebuild inside the outer transaction can leave a stale counter if that transaction rolls back (it needs a lost key, a free seat and a waitlist at once); (c) a seat take whose reply is lost overstates the counter by one, which is safe.
- A14: Email matching is case-insensitive and trimmed. Attendee pages hold 50 items (max 100); search pages 20 (max 50). Names are 1 to 100 characters, titles 1 to 150.
- A15: The seed has a fan meeting (capacity 50, 20 confirmed), a concert (capacity 10,000, 200 confirmed) and a sold-out fan meeting (capacity 5, 5 confirmed, 3 waitlisted).

## Key decisions and trade-offs

- Redis Lua seat counter as the admission gate, Postgres as the source of truth. The gate makes the hot path O(1) and keeps overflow sign-ups from inflating the counter. The price is two stores that can disagree (see A13).
- The slow paths (counter rebuild, cancel and promotion) take the event row lock in Postgres, so promotions happen one at a time and in waitlist order.
- SSE with Redis pub/sub carrying counts only. It is simple and leaks no personal data, but clients refetch after every message.
- One capacity per event, no areas. It keeps the seat decision a single number.
- Cache TTLs of 15 s (event summary, deleted on change) and 30 s (search), with jitter so keys do not expire together.
- 503 when Redis is down for sign-up and for a cancel that frees a seat: refusing is safer than overselling.
- Tests: the sign-up and waitlist logic has unit tests, and a few integration tests cover what unit tests cannot. There is no E2E suite: the UI is thin and the risk is in the seat logic.

### Why Redis for the seat counter instead of only the database

What I chose: the seat decision is one atomic Redis Lua script. Postgres stays the source of truth (the confirmed rows, the unique email index and the waitlist order), and the Redis counter is rebuilt from it when it is missing.

Why: with Postgres only, every sign-up for one event has to take a lock on that event (or run a counted insert), so a rush for 10,000 to 100,000 seats serializes on a single row and slow lock waiters pile up on the connection pool. Redis decides in one O(1) round trip without touching the database, rejects overflow sign-ups cheaply, and the same service gives me the read cache and the pub/sub for live updates. That fits the brief's assumptions: read heavy, high consistency under bursts, near-realtime updates, room to grow to 100,000 seats.

What it costs:

- **A single point of failure, and a single point of trust.** Every admission decision goes through one Redis. When it is down, sign-up and seat-freeing cancels return 503 (fail closed, so seats are never oversold) and the database alone cannot take sign-ups in this design. One Redis instance can also lose data on a crash. Replication with failover (Sentinel or a cluster), persistence (AOF) and authentication are future work.
- **Two stores that can disagree.** The counter and the confirmed rows can drift apart after a crash, a lost reply or a failed commit. I handle it with compensation under the event lock, deleting the counter key whenever an outcome is unknown, and a rebuild from Postgres, but small windows remain (assumption A13) and there is no reconciliation job yet. The concurrency logic is harder to reason about than a plain row lock: it needed several review rounds to get right.
- **More to run and maintain.** One more service to deploy, monitor, size, upgrade and secure, more failure modes to test, and key, TTL and invalidation rules to keep correct.

When Postgres alone would be the better choice: small events (hundreds of seats) and low traffic. It is simpler, has one source of truth and cannot diverge. I accepted the cost of Redis because the brief asks for large events and bursts, and I kept Postgres authoritative (the unique index stops a double sign-up whatever Redis says, and the counter can always be rebuilt).

## Tests and why

- Unit tests on sign-up, cancel, create and read use cases protect the oversell and promotion-order rules (R4 to R9) quickly and without infrastructure.
- Integration tests with real Postgres and Redis prove what mocks cannot: the SQL constraints (one email per event), the Lua gate, and the races (parallel sign-ups on a small capacity, concurrent cancels).
- One web test checks the sign-up result wording for a waitlisted person.

## Not done and next steps

- No accounts; one shared admin token.
- No rate limiting, no cap on SSE connections, no security headers.
- No email notifications.
- The page does not update the visitor's own position or notify them of a promotion (it needs a per-attendee status endpoint, which would be the next step; the lists and counts do update live).
- No event edit or delete.
- No load test of the 100,000-seat path.
- No counter reconciliation job; known gaps from A13 remain.
- `streamUpdates` swallows subscribe failures by design, so a client may get a stream with no updates until it reconnects.
- Search is prefix full-text only.
- Next: improve better UX with make decision about what the attendee can see, the user journey, a reconciliation job, rate limiting, security headers, a load test, and a browser-level test.

Planned features (the author will add these):

- **A password for an event.** A private event that needs a password to open the page or to sign up. It needs a hashed password per event, a check in the sign-up and attendee routes, and a way for the admin to set it when creating the event.
- **Authentication.** Real accounts and login for organisers and attendees, replacing the shared admin token and the email-as-identity rule, with per-organiser ownership of events and a safer way to cancel than id plus email.
- **Email after a successful sign-up (and after a promotion).** Send a confirmation or "you got a seat" email. It should go through an outbox or a queue so it is sent after the commit and outside the event lock, with retries. The after-commit hook that already publishes the live update is the natural place to hang it.
- **Redis hardening** as described above: replication or Sentinel, persistence, authentication, and a reconciliation job that compares the counter with the confirmed rows.

## Time spent

TODO: Over 4 hours

## AI usage notes

- in this project, i spent time to change the assumptions about the this app allow for booking for the ticket platform concept, so it direct into choose the booking with seat rules, a large system in while we just need a small platform for small event to signup with username and email to register. And in default, AI choose the standard clean architecture with very detail, i have to hold this assumption and force AI working on simple architecture to get the final MVP first.
i try to verify the unit tests and integration tests and make sure i have some meaning tests. And i verify the application i the browser like a end user.

## More

- Part 1 answers: [part1.md](part1.md)
- The AI workflow used to build this: [.claude/README.md](.claude/README.md)
