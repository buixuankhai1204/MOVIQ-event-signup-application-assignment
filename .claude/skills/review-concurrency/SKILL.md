---
name: review-concurrency
description: Audit the seat-reservation code for race conditions — sign-up into the last seat, duplicate sign-ups, cancel with waitlist promotion — in this Node/TypeScript + Postgres app. Use after changing any code that reads then writes attendee or seat state under concurrent requests.
---

# Review concurrency (seats)

The risk is simple: two requests read "one seat left" and both confirm. Every path that changes
seat state needs a guard that does not depend on timing.

## Paths to check

1. **Sign-up.** Opens a transaction, locks the event row with `SELECT ... FOR UPDATE`, counts
   confirmed attendees, then inserts as `confirmed` if there is room or `waitlisted` otherwise.
   Duplicate email is stopped by `UNIQUE (event_id, email)`.
2. **Cancel.** In one transaction: lock the event, mark the attendee `cancelled`, and if the
   attendee was confirmed, promote the earliest waitlisted attendee (`ORDER BY created_at, id
   LIMIT 1 FOR UPDATE`) to `confirmed`.
3. **Event edit that reduces capacity.** Must not drop below the current confirmed count, checked
   under the same lock.

## Checklist

- [ ] The count and the insert or update happen in the same transaction under the same lock.
- [ ] The lock is taken before the count, not after.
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
