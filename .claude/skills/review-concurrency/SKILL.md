---
name: review-concurrency
description: Audit the seat-reservation code for race conditions — sign-up into the last seat, duplicate sign-ups, cancel with waitlist promotion — in this Node/TypeScript + Postgres app. Use after changing any code that reads then writes attendee or seat state under concurrent requests.
---

# Review concurrency (seats)

The risk is simple: two requests read "one seat left" and both confirm. Every path that changes
seat state needs a guard that does not depend on timing.

## Paths to check

1. **Sign-up.** One atomic Redis `INCR` on the ticket area counter decides: a value at or below
   capacity inserts `confirmed`, a value above capacity is undone with `DECR` and the person is
   inserted as `waitlisted` under the area row lock. If the Postgres insert fails, `DECR`.
   Duplicate email is stopped by `UNIQUE (event_id, email)` (partial: not cancelled).
2. **Cancel.** In one transaction: lock the event, mark the attendee `cancelled`, and if the
   attendee was confirmed, promote the earliest waitlisted attendee (`ORDER BY created_at, id
   LIMIT 1 FOR UPDATE`) to `confirmed`.
3. **Event edit that reduces capacity.** Must not drop below the current confirmed count, checked
   under the same lock.

## Checklist

- [ ] The seat decision is one atomic `INCR`, never `GET` then `SET`.
- [ ] Every failure path after the `INCR` compensates with `DECR`.
- [ ] The counter is rebuilt from Postgres when its key is missing.
- [ ] Waitlist join, cancel and promotion run in one transaction under the area row lock.
- [ ] Promotion selects the waitlisted row with `FOR UPDATE` or a single guarded `UPDATE`.
- [ ] Nothing slow runs while the lock is held (no email, no HTTP call).
- [ ] Cache invalidation runs after commit.
- [ ] Isolation level is stated. With `READ COMMITTED`, the lock is what prevents the race.

## Test to write

Fire 20 concurrent sign-ups at an event with capacity 5 using a pool of at least 20
connections. Expect exactly 5 confirmed, 15 waitlisted, and no duplicate positions. Then fire
concurrent cancels against confirmed attendees and expect the waitlist to promote in order with
no seat left empty while someone waits.

## Report

For each path: safe or unsafe, with `file:line` and the interleaving that breaks it if unsafe.
