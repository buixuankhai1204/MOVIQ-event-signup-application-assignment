---
id: 1-seat-signup-waitlist
title: Seats — event signup with waitlist
status: in-review
merge_policy: human
approved_by:
approved_at:
approved_spec_sha:
---

# Seats — event signup with waitlist

## Goal

Organizers of fan meetings and small or medium concerts create events with limited capacity;
attendees sign up, and when an area is full they join a waitlist and see their position. When
someone cancels, the first person on that waitlist is promoted automatically. The system is read
heavy (about 100 reads per write), must never oversell, and shows seat changes near-realtime.

The brief (assignment PDF, four items): create event; event page; sign up with waitlist; cancel
with automatic promotion. Extra asks from the user, treated as part of this epic: search events,
ticket areas instead of seat numbers, Redis counter, SSE.

## Scope

In: create event with ticket areas; search/list events; event page (details, seats left per area,
attendee list, waitlist); sign up; waitlist with position; cancel with promotion; SSE stream of
seat counts; Redis seat counter and read cache; seed data; README run instructions.
This is sign-up behavior, not booking: a sign-up reserves a place, with no payment, no hold timer and no checkout.
Out: E2E tests, login or accounts, email sending, payments, seat numbers, event edit or delete,
load testing (the 100,000-seat path is designed for, not measured), Redis Cluster.

## Requirements

| ID | Requirement (EARS) | Proven by (tier and assertion) |
|---|---|---|
| R1 | When an organizer submits a title, a future date and time, and at least one ticket area with a name and a whole-number capacity from 1 to 100,000, the system shall create the event with its areas. | unit: `createEvent` accepts valid input, rejects capacity 0, no areas, past date, duplicate area names |
| R2 | When a visitor requests the event list with an optional title search, the system shall return upcoming events ordered by start time, one page at a time. | integration: seeded events are returned in `starts_at` order; the search `q` narrows by title prefix; a second page continues after the first |
| R3 | When a visitor opens an event page, the system shall return the event details, seats left per ticket area, and the first page of confirmed attendees and of the waitlist in order. | integration: after 3 confirmed and 2 waitlisted sign-ups, the response shows seats left, 3 attendees and the waitlist in sign-up order |
| R4 | When an attendee signs up to a ticket area with fewer confirmed attendees than its capacity, the system shall confirm them. | unit: `signUp` with a free seat returns `confirmed`; integration: the last seat confirms |
| R5 | When an attendee signs up to a full ticket area, the system shall add them to that area's waitlist and return their position. | unit: the sign-up after the last seat returns `waitlisted` with position 1, the next position 2 |
| R6 | If an email already holds a confirmed or waitlisted spot in the event, the system shall reject a second sign-up with a conflict and keep the seat counter unchanged. | integration: duplicate email returns a conflict and the counter equals the confirmed count |
| R7 | While many sign-ups for one ticket area arrive at the same time, the system shall confirm exactly as many attendees as the capacity and waitlist the rest. | integration: 20 parallel sign-ups on capacity 5 give 5 confirmed, 15 waitlisted with positions 1 to 15 and no gap or repeat |
| R8 | When a confirmed attendee cancels and the ticket area's waitlist is not empty, the system shall promote the first waitlisted attendee in the same operation. | integration: cancel under a non-empty waitlist promotes the earliest waitlisted person |
| R9 | When a confirmed attendee cancels and the waitlist is empty, the system shall free the seat so the next sign-up is confirmed. | unit: cancel with an empty waitlist calls `DECR`, so seats left rises by 1 |
| R10 | When a waitlisted attendee cancels, the system shall remove them from the waitlist without promoting anyone. | unit: cancelling a waitlisted attendee leaves every confirmed attendee unchanged |
| R11 | When seats left, the attendee list or the waitlist of an event change, the system shall push an update to every open SSE connection of that event, across all API instances. | integration: after a real sign-up commits, two subscribers on two Redis connections both receive the message and the summary key is gone |
| R12 | While Redis is unavailable, the system shall still serve the event list and event page from Postgres. | integration: with Redis stopped, `GET /api/events/:id` returns 200 |
| R13 | When the Redis seat counter of a ticket area is missing, the system shall rebuild it from the confirmed count in Postgres before any sign-up uses it. | integration: delete the counter key; the next sign-up confirms or waitlists correctly |
| R14 | If a sign-up fails after the seat counter was incremented, the system shall undo the increment. | unit: a repository failure after the increment leaves the counter at its old value |
| R15 | The system shall answer event list and event page requests that hit the cache in under 300 ms at the 95th percentile on the seeded data set. | integration: 200 sequential cache-hit `GET /api/events` and `GET /api/events/:id` calls on seeded data have p95 below 300 ms (a smoke check, not a load test) |
| R16 | When a waitlisted attendee ahead of someone cancels, the system shall move the people behind them up by one position. | integration: with 3 waitlisted, cancelling position 2 leaves positions 1 and 2 |
| R17 | The system shall not include names or emails in any SSE message. | unit: the payload published by sign-up and cancel contains only ids and counts (`streamUpdates` forwards it unchanged) |
| R18 | While an area has a non-empty waitlist, the system shall not confirm a new sign-up into a seat freed by a cancel. | integration: a sign-up racing a cancel on a full area with a waitlist is waitlisted, and the promoted person holds the seat |
| R19 | When an operator runs the seed script on a migrated database, the system shall load three sample events with ticket areas and attendees. | integration: after `migrate` and `seed`, the event list returns 3 events and the largest area has 200 attendees |

## Assumptions

### Product assumptions (from the user)

- P1: The app supports entertainment events such as fan meetings and small concerts, and uses
  sign-up behavior (register, waitlist, cancel), not booking (no payment, hold or checkout).
- P2: Each event can serve 10,000 seats.
- P3: Search events must answer in under 300 ms with high availability.
- P4: Sign-up is highly consistent: no race condition may oversell or double-promote.
- P5: The system is read heavy (about 100 reads per write) and must support high read throughput.
- P6: No specific seats: the unit of capacity is the ticketing area (A1).
- P7: Traffic can scale to 100,000 seats per event (see A11).

### Design assumptions


Every default chosen without asking the user. Each has a one-line reason.

- A1: **Ticket areas.** An event has one or more ticket areas (for example "Standing", "VIP"), each
  with its own capacity. The brief's single capacity is the case of one area. No seat numbers.
- A2: **No login.** Anyone can create an event or sign up. An attendee is identified by email within
  one event: one email holds at most one non-cancelled spot per event (across all its areas). A
  cancelled email may sign up again and goes to the back of the waitlist.
- A3: **Waitlist is per ticket area**, ordered by sign-up time with a database sequence as the
  tie-break. Promotion never moves a person between areas.
- A4: **Cancel needs no login.** The cancel route takes the attendee id returned at sign-up. The id
  is an unguessable UUID that acts as the secret; the attendee list shows names but not ids.
- A5: **Source of truth is Postgres.** The Redis counter `seats:{areaId}:taken` equals the number of
  confirmed attendees and is the fast admission gate; it is rebuilt from Postgres when missing.
- A6: **Redis down means sign-up and cancel return 503** (fail closed, so seats are never
  oversold), while reads fail open to Postgres. See Q3.
- A7: **Sign-up writes to Postgres synchronously.** No queue or broker: the request returns after the
  row is committed. Simple, and still fast because the seat decision is one Redis round trip.
- A8: **SSE pushes counts only** (seats left per area, waitlist length, a change marker). The browser
  refetches the lists, so no names or emails travel over the stream. Fan-out across API instances
  goes through Redis pub/sub. `Last-Event-ID` replay is not built; a reconnecting client refetches.
- A9: **Read path.** The event page summary is cached in Redis (60 s TTL with jitter) and deleted
  after each commit that changes it. The event list is cached for 30 s with jitter and is not
  invalidated, so it can lag by up to 30 s; it shows titles, dates and area names only, never
  seats left. If a summary `DEL` fails because Redis is down, the event page can show stale seats
  left for up to 60 s until the TTL ends. Attendee and waitlist lists are
  paginated (50 per page) straight from Postgres through an index and are not cached (personal data).
- A10: **Search** is a title prefix match plus "upcoming only", with keyset pagination on
  `(starts_at, id)`. Full-text search is not built.
- A11: **Scaling to 100,000 seats.** The seat decision is O(1) (`INCR`) and independent of capacity;
  lists are paginated; Redis keys carry the event id in a hash tag (`{eventId}`) so a Redis Cluster
  could be added later. 100,000 seats is designed for, not load-tested.
- A12: **Times.** Dates are stored in UTC (`timestamptz`) and shown in the browser's time zone. A
  past date is rejected on creation.
- A13: **Residual risk, stated.** If Redis loses its data while a sign-up is between its `INCR` and
  its commit, the rebuilt counter can briefly undercount by the number of in-flight sign-ups. The
  rebuild runs under the area row lock to keep this window small; a reconciliation job is not built.
- A14: **Small defaults.** Email matching is case-insensitive and trimmed. Attendee pages hold 50
  items (maximum `limit` 100); the event list defaults to 20 (maximum 50). The waitlist has no upper
  limit. Names are 1 to 100 characters, titles 1 to 150.
- A15: **Latency check.** R15 measures cache hits on the seeded data (3 events, areas of 5, 500 and
  10,000 seats). A miss goes to indexed Postgres queries and is expected to stay under 300 ms at this
  size but is not asserted.

## Open questions

`/epic-run` refuses to start while any is unanswered.

- Q1: Do ticket areas each have their own capacity (default), or does the event have one total
  capacity with areas only as labels? (default: own capacity per area)
- Q2: Should the one-email rule hold per event across areas (default), or per area?
  (default: per event)
- Q3: With Redis down, should sign-up fail with 503 (default) or fall back to a slower Postgres-only
  path with the row lock? (default: 503; the fallback doubles the code to test)
- Q4: Is the attendee id as a cancel secret enough (default), or should cancel require the email
  too? (default: id only; email would add a form field and no real security without a mailbox check)
- Q5: Should the waitlist live in Postgres (default) or in a Redis list? (default: Postgres: it
  survives a Redis restart and it is the source of truth for promotion order)
- Q6: Is the search "title prefix + upcoming" (default) enough for "search events", or do you also
  want a date-range filter? (default: no date range)

## Review log

- 2026-12-18: first draft.
- 2026-12-18: user comments: product assumptions P1 to P7, sign-up not booking, model per task, fewer and more meaningful tests (see tasks.md change log).
- 2026-12-18: after spec review: split R8, R10, R11; added R16 to R18; R15 now an integration assertion; capacity CHECK 1 to 100,000; added A14; list cache lag stated in A9.
