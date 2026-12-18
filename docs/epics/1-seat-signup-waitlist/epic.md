---
id: 1-seat-signup-waitlist
title: Seats — event signup with waitlist
status: done
merge_policy: human
approved_by: buixuankhai1204
approved_at: 2026-12-18T04:09:58Z
approved_spec_sha: f7c9ae05e85860c6470cf37b03d6b617bf374ff5
---

# Seats — event signup with waitlist

## Goal

An admin creates entertainment events (fan meetings, small and medium concerts) with a limited
capacity; attendees sign up. When the event is full, new attendees join one waitlist for the event
and see their position. When someone cancels, the first person on the waitlist is promoted
automatically. The system is read heavy (about 100 reads per write), must never oversell, and shows
seat changes near-realtime.

The brief (assignment PDF, four items): create event; event page; sign up with waitlist; cancel
with automatic promotion. Extra asks from the user, part of this epic: full-text search with
filters, a Redis seat counter and read cache, SSE, admin-only event creation, 10,000 seats per event
with a path to 100,000.

## Scope

In: admin creates events; search events (full-text on the title, filters by state and date range);
event page (details, seats left, attendee list, waitlist); sign up; waitlist with position; cancel
with promotion (id and email must match); SSE stream of seat counts; Redis seat counter and read
cache; seed data including a full event with a small waitlist; a Tailwind CSS professional UI for every page (T9); a four-container Docker setup (web, backend, Redis, Postgres) started with one command (T10); README run instructions.
This is sign-up behavior, not booking: a sign-up reserves a place, with no payment, no hold timer and
no checkout.
Out: E2E tests, user accounts and login (admin uses one shared token), email sending, payments, seat
numbers, ticket areas, event edit or delete, re-signup after cancel, a counter reconciliation job,
load testing (the 100,000-seat path is designed for, not measured), Redis Cluster.

## Requirements

| ID | Requirement (EARS) | Proven by (tier and assertion) |
|---|---|---|
| R1 | When an admin submits a title, a future date and time, and a whole-number capacity from 1 to 100,000, the system shall create the event. | unit: `createEvent` accepts valid input and capacity 100,000, and rejects capacity 0, capacity 100,001 and a past date (the 10,000-seat target and the 100,000-seat ceiling are this bound plus the O(1) seat decision of A11) |
| R2 | When a visitor searches events, the system shall match the title with full-text prefix search, apply the optional state (`upcoming`, `past`, `full`) and date-range filters, and return one page ordered by start time. | integration: on seeded events a title word narrows the list, `state` and `from`/`to` narrow it further, and page 2 continues after page 1 |
| R3 | When a visitor opens an event page, the system shall return the event details, seats left, the waitlist length, and the first page of confirmed attendees and of the waitlist in sign-up order. | integration: after 3 confirmed and 2 waitlisted sign-ups the response shows seats left, 3 attendees and the waitlist in order |
| R4 | When an attendee signs up to an event with fewer confirmed attendees than its capacity, the system shall confirm them. | unit: the last free seat returns `confirmed` |
| R5 | When an attendee signs up to a full event, the system shall add them to the event's waitlist and return their position. | unit: the sign-up after the last seat returns `waitlisted` with position 1, the next position 2 |
| R6 | If an email already has a sign-up in the event, including a cancelled one, the system shall reject a new sign-up with a conflict and keep the seat counter unchanged. | unit: a cancelled attendee signing up again is rejected; integration: a duplicate email returns a conflict and the counter equals the confirmed count |
| R7 | While many sign-ups for one event arrive at the same time, the system shall confirm exactly as many attendees as the capacity and waitlist the rest. | integration: 20 parallel sign-ups on capacity 5 give 5 confirmed, 15 waitlisted with positions 1 to 15, no gap or repeat |
| R8 | When a confirmed attendee cancels and the waitlist is not empty, the system shall promote the first waitlisted attendee in the same operation. | unit: cancel promotes the earliest waitlisted person and leaves the counter unchanged; integration: concurrent cancels promote in order |
| R9 | When a confirmed attendee cancels and the waitlist is empty, the system shall free the seat. | unit: cancel with an empty waitlist calls `DECR`, so seats left rises by 1 |
| R10 | When a waitlisted attendee cancels, the system shall remove them from the waitlist without promoting anyone. | unit: cancelling a waitlisted attendee leaves every confirmed attendee unchanged |
| R11 | When a waitlisted attendee ahead of someone cancels, the system shall move the people behind them up by one position. | integration: with 3 waitlisted, cancelling position 2 leaves positions 1 and 2 |
| R12 | When seats left, the attendee list or the waitlist of an event change, the system shall push an update to every open SSE connection of that event, across all API instances. | integration: after a real sign-up commits the update is published and the summary key is gone (T5), and a message published once reaches two subscribers on two Redis connections (T4) |
| R13 | While Redis is unavailable, the system shall still serve search and the event page from Postgres. | integration: with Redis stopped, `GET /api/events/:id` returns 200 |
| R14 | When the Redis seat counter of an event is missing, the system shall rebuild it from the confirmed count in Postgres before any sign-up uses it. | integration: delete the counter key, then the next sign-up confirms or waitlists correctly and the counter matches Postgres |
| R15 | If a sign-up fails after the seat counter was incremented, the system shall undo the increment. | unit: a repository failure after the increment leaves the counter at its old value |
| R16 | The system shall answer search and event page requests that hit the cache in under 300 ms at the 95th percentile on the seeded data set. | integration: 200 sequential cache-hit `GET /api/events` and `GET /api/events/:id` calls on seeded data have p95 below 300 ms (a smoke check, not a load test) |
| R17 | The system shall not include names or emails in any SSE message. | unit: the payload published by sign-up and cancel contains only ids and counts |
| R18 | While the waitlist is not empty, the system shall not confirm a new sign-up into a seat freed by a cancel. | integration: with the cancel transaction held open on the event lock, a sign-up that arrives is waitlisted once the cancel commits, and the promoted person holds the seat |
| R19 | When an operator runs the seed script on a migrated database, the system shall load three sample events, including a full event with three waitlisted attendees. | integration: after `migrate` and `seed`, search returns 3 events and the sold-out event has 5 confirmed and 3 waitlisted attendees |
| R20 | When someone cancels with an attendee id and email that do not match the same sign-up, the system shall refuse and change nothing. | unit: a wrong email on cancel is rejected and the attendee stays confirmed; integration (HTTP): the same request returns 404 |
| R21 | While Redis is unavailable, the system shall reject a sign-up, and a cancel that has to free a seat, with a 503 and write nothing. | unit: with a counter fake that throws, `signUp` and the seat-freeing branch of `cancelSignUp` fail with the unavailable error and the repository fake records no write |
| R22 | If the admin token is missing or wrong, the system shall reject event creation with a 401 and write nothing. | integration (HTTP): `POST /api/events` without the token gets 401 and no event exists |
| R23 | When an operator runs `docker compose up --build` on a machine with Docker, the system shall start the web, backend, Redis and Postgres containers, apply the migrations and serve the app from one address. | verifier (manual, by `curl` and a browser pass): after the single command, the web address returns the app, `GET /api/events` through the web container returns the seeded events, and an SSE stream through the web container receives a seats event after a sign-up |

## Assumptions

### Product assumptions (from the user)

- P1: The app supports entertainment events such as fan meetings and small concerts, and uses
  sign-up behavior (register, waitlist, cancel), not booking (no payment, hold or checkout).
- P2: Each event can serve 10,000 seats.
- P3: Search events must answer in under 300 ms with high availability.
- P4: Sign-up is highly consistent: no race condition may oversell or double-promote.
- P5: The system is read heavy (about 100 reads per write) and must support high read throughput.
- P6: No specific seats: capacity is one number per event and nobody chooses a seat or an area.
- P7: Traffic can scale to 100,000 seats per event (see A11).

### Design assumptions

Decided with the user in the PR comments and in chat (2026-12-18): Q1 one total capacity per event;
Q2 one email per event; Q3 503 when Redis is down; Q4 cancel needs the attendee id and the email;
Q5 waitlist in Postgres; Q6 date-range filter included.

- A1: **No seat numbers, no ticket areas.** An event has one capacity, one seat counter and one
  waitlist. Attendees never choose an area.
- A2: **No user accounts.** Only an admin can create events, with a shared admin token sent in the
  `X-Admin-Token` header and set through the `ADMIN_TOKEN` environment variable; the admin page of
  the web app asks for it and keeps it in `sessionStorage`. Anyone can sign up. An attendee is
  identified by email within one event: one email has at most one sign-up per event. A cancelled
  attendee cannot sign up again for that event.
- A3: **One waitlist per event**, ordered by sign-up time with a database sequence as the tie-break.
- A4: **Cancel needs the attendee id and the email**, and both must belong to the same sign-up. A
  mismatch returns 404 whichever of the two is wrong. After sign-up the browser keeps the id and
  email in `sessionStorage` for the event, so the page offers "Cancel my spot" for that session. The
  attendee list shows names, never ids or emails.
- A5: **Source of truth is Postgres.** The Redis counter `seats:{eventId}:taken` equals the number
  of confirmed attendees and is the fast admission gate. The gate is one atomic Lua script that
  increments only while the value is below the capacity (so overflow sign-ups never inflate the
  counter) and returns the new value or -1. The counter is rebuilt from Postgres when missing.
- A6: **Redis down means sign-up, and a cancel that has to free a seat, return 503** (fail closed,
  so seats are never oversold), while reads fail open to Postgres. A cancel of a waitlisted spot, or
  a cancel that promotes the first waitlisted person, does not touch the counter and still works.
- A7: **Sign-up writes to Postgres synchronously.** No queue or broker: the request returns after
  the row is committed.
- A8: **SSE pushes counts only** (seats left, waitlist length, a change marker). The browser
  refetches the lists, so no names or emails travel over the stream. Fan-out across API instances
  goes through Redis pub/sub. `Last-Event-ID` replay is not built; a reconnecting client refetches.
- A9: **Read path.** The event page summary is cached in Redis for 15 s and the search and list
  results for 30 s, each with up to 10 % jitter (the user asked for "30 s for the event list and
  15 s for each event"). The summary is deleted after each commit that changes it, so the event page
  is fresh unless a delete fails, then it is stale for up to 15 s. Search results are not
  invalidated and can lag by up to 30 s; they show title, date, capacity and `full` state, never
  exact seats left. Attendee and waitlist lists are paginated (50 per page) from Postgres through an
  index and are not cached (personal data).
- A10: **Search** is Postgres full-text search on the title (a stored `tsvector` with a GIN index,
  `simple` configuration, prefix matching on each typed word). Filters: `state` is `upcoming`
  (starts in the future), `past`, or `full` (someone is on the waitlist: an event that just reached capacity with an empty waitlist is not yet listed as full); `from` and `to` bound
  `starts_at`. Results are ordered by `starts_at` then id with keyset pagination. Typo tolerance and
  ranking are not built.
- A11: **Scaling to 100,000 seats.** The seat decision is O(1) (`INCR`) and independent of capacity;
  lists are paginated; Redis keys carry the event id in a hash tag (`{eventId}`) so a Redis Cluster
  could be added later. 100,000 seats is designed for, not load-tested.
- A12: **Times.** Dates are stored in UTC (`timestamptz`) and shown in the browser's time zone. A
  past date is rejected on creation.
- A13: **Counter reconciliation is not built** (the user said so). If Redis loses its data while a
  sign-up is between its `INCR` and its commit, the rebuilt counter can briefly undercount by the
  number of in-flight sign-ups. The rebuild runs under the event row lock to keep this window small. The same small window exists after any counter key deletion (a failed COMMIT, give-back or cancel), when fast-path sign-ups between their take and their COMMIT are not yet counted by the rebuild. Also, a cancel that fails after its release can leave the counter one seat low until the key is dropped and rebuilt a moment later. These faults are rare database errors, not normal traffic, and a rebuild also promotes waitlisted people if a seat is free. Known gaps accepted by the user after review: (a) a cancel whose Redis release is applied but whose reply is lost leaves the counter one seat low until the key is next rebuilt, so one extra sign-up could be confirmed over capacity, (b) a slow-path rebuild inside the outer transaction can leave a stale counter if that transaction then rolls back (it needs a lost key, a free seat and a waitlist at once), and (c) a seat take whose reply is lost overstates the counter by one, which is safe.
- A14: **Small defaults.** Email matching is case-insensitive and trimmed. Attendee pages hold 50
  items (maximum `limit` 100); the search page defaults to 20 (maximum 50). The waitlist has no upper
  limit. Names are 1 to 100 characters, titles 1 to 150.
- A15: **Latency and waitlist seed.** R16 measures cache hits on the seeded data. The seed has three
  events: a fan meeting with capacity 50 and 20 confirmed, a concert with capacity 10,000 and 200
  confirmed, and a sold-out fan meeting with capacity 5, 5 confirmed and 3 waitlisted, so the user
  can cancel one confirmed attendee and watch the first waitlisted person get the seat.

- A16: **UI and containers (added by the user during the build).** Every page uses Tailwind CSS with a responsive, accessible layout (labels, focus rings, live-region announcements, readable contrast, loading, empty and error states). The Docker setup has four containers: `web` (nginx serving the built React app and proxying `/api` to the backend with SSE buffering off), `api` (the Node server, which applies migrations on start and loads the sample events when `SEED_ON_START` is true), `postgres` and `redis`. Host ports are configurable through `WEB_PORT`, `API_PORT`, `POSTGRES_PORT` and `REDIS_PORT` (defaults 8080, 3000, 5432, 6379), so the one-command run does not clash with a local dev setup. `docker compose up -d postgres redis` still starts only the two services for local development and tests. The compose default admin token is a placeholder that the README tells the reader to change.

## Open questions

None. Q1 to Q6 are answered (see Design assumptions).

## Next epic (planned by the author, not part of this epic)

These stay out of scope here and are recorded in the README under "Not done and next steps":

- A password for an event (private events).
- Authentication: accounts and login for organisers and attendees, replacing the shared admin token and the email-as-identity rule.
- Email after a successful sign-up and after a promotion, sent through an outbox or queue after commit and outside the event lock.
- Redis hardening (replication or Sentinel, persistence, authentication) and a counter reconciliation job. The trade-off of using Redis as the admission gate (a single point of failure and trust, two stores that can disagree, more to run) is written up in the README under "Key decisions and trade-offs".

## Review log

- 2026-12-18: first draft, then spec-review rounds 1 to 3.
- 2026-12-18: user comments on the PR and in chat: one capacity per event (ticket areas removed),
  admin-only creation, no re-signup after cancel, cancel needs id and email, full-text search with
  filters, cache 15 s and 30 s, seed with a full event and waitlist, product assumptions P1 to P7.
  Requirements renumbered R1 to R22 (adds R6 cancelled re-signup, R20 cancel identity, R21 Redis-down 503, R22 admin 401).
- 2026-12-18: spec review found an inflation race in the INCR-then-DECR gate: replaced by a conditional atomic increment (Lua script).
- 2026-12-18: run, user request in chat: Tailwind UI for all pages (T9) and a four-container Docker setup with a one-command run (T10, adds R23 and A16). The epic goes back to `running` until T9 and T10 merge, and exceeds the 8-task cap on the user's explicit request.
- 2026-12-18: run finished: all tasks T1 to T10 merged into the epic branch through their own PRs. Wording fixes after the epic review: R21 and A6 (cancel needs Redis only when it frees a seat), README A6 and A11 (the seat decision is a Lua script, not a plain INCR).
- 2026-12-18: README now has the five sections the brief asks for (run, assumptions, decisions and trade-offs including the Redis cost, not done and next steps, time spent as an author TODO) and the planned features are recorded above. No further verification was run on this docs-only change, on the user's instruction.
