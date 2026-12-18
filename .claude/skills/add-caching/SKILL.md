---
name: add-caching
description: Add a Redis cache-aside layer to the read-only event page data (event details and seats left) for this Node/TypeScript app, with a short TTL and jitter, a timeout, fail-open behaviour when Redis is down, and invalidation after sign-up and cancel commits. Never use the cache for the capacity decision. Use when a read path is hot or when the brief's Redis requirement is being implemented.
---

# Add caching (Redis)

## What to cache

- Cache the event page summary: title, date and time, capacity, seats left, and counts of
  confirmed and waitlisted people. Key: `event:{eventId}:summary`.
- Do not cache the full attendee or waitlist lists with names and emails. They are personal data,
  they change on every sign-up, and they add little to a page that already reads well from
  Postgres. If they are cached at all, keep them out of Redis for now and say so in the README.
- The cached summary is read-only and is never the capacity decision. The capacity decision is the
  Redis seat counter (atomic `INCR`), and Postgres stays the source of truth that the counter is
  rebuilt from. Do not mix the two: the summary key and the counter key are different keys.

## Pattern: cache-aside

1. Read `event:{id}:summary` with a timeout of about 100 ms.
2. On a hit, return it.
3. On a miss, read from Postgres, write to Redis with `SET ... EX <ttl>`, and return.
4. TTL is 60 seconds plus up to 10 seconds of random jitter, so keys do not expire together.

## Invalidation

- After a sign-up or cancel transaction commits, delete `event:{id}:summary`. Delete after commit,
  never inside the transaction, so a rollback cannot leave a wrong value.
- Event edits delete the same key.
- If the delete fails, log it with the event id and let the TTL bound the staleness.

## Failure behaviour

- Redis errors and timeouts fail open: log a warning and read from Postgres. A Redis outage must
  not block sign-up or the event page.
- Keys are built only from validated UUIDs.
- Values are JSON with no personal data.

## Checklist

- [ ] Cache wrapper is behind a small interface so use cases do not import `ioredis` directly; the
      adapter lives in the repository or infrastructure layer.
- [ ] TTL with jitter, command timeout set.
- [ ] Invalidation after commit on every write path that changes seats.
- [ ] Test: with Redis stopped, the event page still loads from Postgres.
- [ ] Test: after a sign-up commits, the next read shows the new seats-left value.
