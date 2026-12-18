# Design: Seats — event signup with waitlist

## Stack and layers

- Backend: Node.js + TypeScript, Express for HTTP, one process (monolith), stateless so several
  instances can run behind a load balancer. Layers: `src/domain`, `src/usecase`, `src/repository`,
  `src/presentation`. Dependencies point inward (see the `clean-architecture-check` hook).
- Frontend: React + TypeScript under `web/`, calling the HTTP API and one SSE stream.
- Data: Postgres through the `pg` driver (source of truth). Schema changes are numbered SQL files
  in `db/migrations/`.
- Redis (`ioredis`, behind ports in `src/usecase/ports.ts`, adapters in `src/repository/redis/`):
  seat counter per event, cached reads, pub/sub for SSE.
- Realtime: SSE from the API to React (`text/event-stream`).
- Admin: one shared token in the `ADMIN_TOKEN` environment variable, checked in the presentation
  layer with a constant-time compare. No user accounts.

```mermaid
flowchart LR
  W[React web] -- HTTP --> API[Express API instances]
  W -- SSE --> API
  API -- "SQL (source of truth)" --> PG[(Postgres)]
  API -- "INCR/DECR, cache, pub/sub" --> RD[(Redis)]
  RD -- "pub/sub message" --> API
```

## Data model

| Table | Columns (key ones) | Constraints and indexes |
|---|---|---|
| events | id uuid, title text, starts_at timestamptz, capacity int, waitlist_count int, title_tsv tsvector (generated from `to_tsvector('simple', title)`), created_at timestamptz | `CHECK (capacity BETWEEN 1 AND 100000)`, `CHECK (waitlist_count >= 0)`, GIN index on `title_tsv`, index `(starts_at, id)` |
| attendees | id uuid, event_id uuid → events, name text, email text, status text (`confirmed`, `waitlisted`, `cancelled`), seq bigint identity, created_at timestamptz | `UNIQUE (event_id, lower(email))` (cancelled rows count, so a cancelled person cannot sign up again), index `(event_id, status, seq)` |

`seq` gives a deterministic waitlist order. Position = number of waitlisted rows in the event with a
smaller `seq`, plus 1. `waitlist_count` changes only inside the event row lock, on waitlist join,
promotion and waitlisted cancel, and drives the `full` search state and the waitlist length.

Redis keys (the `{eventId}` hash tag keeps one event's keys on one cluster slot later):

| Key | Value | Notes |
|---|---|---|
| `seats:{eventId}:taken` | integer = confirmed count, never above capacity | no TTL, rebuilt from Postgres when missing, changed only by the take script and `DECR` |
| `evt:{eventId}:summary` | JSON, no personal data | TTL 15 s + jitter, deleted after commit |
| `events:search:<hash of q, state, from, to, cursor, limit>` | JSON page | TTL 30 s + jitter, not invalidated |
| channel `evt:{eventId}:updates` | JSON counts | published after commit |

## Routes

| Method | Path | Request | Success | Errors | Requirements |
|---|---|---|---|---|---|
| POST | /api/events | header `X-Admin-Token`, body title, starts_at, capacity | 201 event | 400 validation, 401 missing or wrong token | R1, R22 |
| GET | /api/events | query `q`, `state`, `from`, `to`, `limit`, `cursor` | 200 `{items, nextCursor}` | 400 | R2, R13, R16 |
| GET | /api/events/:id | — | 200 event with seats_left and waitlist_length | 404 | R3, R13, R16 |
| GET | /api/events/:id/attendees | query `status` (confirmed or waitlisted), `limit`, `cursor` | 200 `{items (with position for waitlist), nextCursor}` | 400, 404 | R3, R11 |
| POST | /api/events/:id/signups | name, email | 201 `{attendeeId, status: confirmed}` or `{attendeeId, status: waitlisted, position}` | 400, 404, 409 duplicate email, 503 Redis down | R4, R5, R6, R7, R14, R15, R18, R21 |
| POST | /api/events/:id/signups/:attendeeId/cancel | email | 200 `{promoted: attendeeId or null}` | 404 unknown id or email mismatch, 503 | R8, R9, R10, R11, R18, R20, R21 |
| GET | /api/events/:id/stream | — | 200 SSE `seats` events with counts | 404 | R12, R17 |

Cancel is a `POST` with a body because it needs the email next to the id, and `DELETE` bodies are
not reliable through proxies.

## Flows

### D1 — Create event (admin)

```mermaid
sequenceDiagram
  participant O as Admin (React)
  participant P as Presentation (Express)
  participant U as Usecase CreateEvent
  participant R as Repository (pg)
  participant C as Redis adapter
  O->>P: POST /api/events with X-Admin-Token
  P->>P: check admin token (401 if missing or wrong)
  P->>U: createEvent(input)
  U->>U: validate (domain rules)
  U->>R: BEGIN, insert event, COMMIT
  U->>C: SET seats:{eventId}:taken 0 NX
  U-->>P: event
  P-->>O: 201 event
  Note over U,C: a failed counter SET is logged and ignored, D7 rebuilds it lazily
  Note over P,O: 400 on validation failure, nothing written
```

### D2 — Sign up, seat available (fast path)

```mermaid
sequenceDiagram
  participant A as Attendee (React)
  participant P as Presentation
  participant U as Usecase SignUp
  participant C as Redis adapter
  participant R as Repository (pg)
  A->>P: POST /api/events/:id/signups
  P->>U: signUp(eventId, name, email)
  U->>R: read event and capacity (404 if unknown)
  U->>C: take script on seats:{eventId}:taken with capacity
  C-->>U: n (the seat was taken, n <= capacity) or -2 (key missing, D7 rebuild then retry)
  Note over U,C: Redis unreachable, 503 and nothing written. If the give-back itself fails, DEL the counter key so the next request rebuilds it from Postgres.
  U->>R: BEGIN, insert attendee confirmed, COMMIT
  alt insert fails before COMMIT (duplicate email or error)
    U->>R: BEGIN, SELECT event FOR UPDATE (give the seat back under the lock)
    alt waitlist not empty
      U->>R: promote earliest waitlisted, waitlist_count - 1 (counter unchanged)
    else waitlist empty
      U->>C: DECR seats:{eventId}:taken (no-op if the key is missing)
    end
    U->>R: COMMIT
    U-->>P: 409 or error
    P-->>A: 409 or 500
  else error thrown at COMMIT (outcome unknown, the row may exist)
    U->>C: DEL seats:{eventId}:taken (no give-back, the next request rebuilds it from Postgres)
    U-->>P: error
    P-->>A: 500
  else committed
    U->>C: DEL evt:{eventId}:summary, PUBLISH evt:{eventId}:updates
    U-->>P: confirmed
    P-->>A: 201 confirmed
  end
```

### D3 — Sign up, event full (waitlist)

```mermaid
sequenceDiagram
  participant A as Attendee (React)
  participant P as Presentation
  participant U as Usecase SignUp
  participant C as Redis adapter
  participant R as Repository (pg)
  A->>P: POST /api/events/:id/signups
  P->>U: signUp(eventId, name, email)
  U->>R: read event and capacity (404 if unknown)
  U->>C: take script on seats counter with capacity
  C-->>U: -1 (full, the counter is not changed) or -2 (key missing, D7 rebuild then retry)
  U->>R: BEGIN, SELECT event FOR UPDATE
  U->>C: take script again under the lock
  alt a seat was freed meanwhile (n <= capacity)
    U->>R: insert attendee confirmed, COMMIT
  else still full (-1)
    U->>R: insert attendee waitlisted, waitlist_count + 1, compute position, COMMIT
  end
  U->>C: DEL evt:{eventId}:summary, PUBLISH evt:{eventId}:updates
  U-->>P: confirmed or waitlisted position
  P-->>A: 201
  Note over U,C: Redis failure under the lock rolls back and returns 503. Duplicate email or a failed insert after a seat was taken: give the seat back under the lock as in D2, then 409 or 500.
```

### D4 — Cancel and promote

```mermaid
sequenceDiagram
  participant A as Attendee (React)
  participant P as Presentation
  participant U as Usecase CancelSignUp
  participant R as Repository (pg)
  participant C as Redis adapter
  A->>P: POST /api/events/:id/signups/:attendeeId/cancel with email
  P->>U: cancel(eventId, attendeeId, email)
  U->>R: find attendee by id, event and lower(email) (404 if no match)
  U->>R: BEGIN, SELECT event FOR UPDATE, mark attendee cancelled
  alt attendee was confirmed and waitlist not empty
    U->>R: promote earliest waitlisted (ORDER BY seq LIMIT 1), waitlist_count - 1
    Note over U,C: counter unchanged, the freed seat is handed over so a new sign-up cannot take it
  else attendee was confirmed and waitlist empty
    U->>C: DECR seats counter (inside the lock, after the row update, no-op if the key is missing)
  else attendee was waitlisted
    U->>R: waitlist_count - 1
    Note over U: no promotion, no counter change
  end
  U->>R: COMMIT
  Note over U,C: if COMMIT fails after the DECR, DEL the counter key so the next request rebuilds it from Postgres (an INCR could push the counter above the capacity)
  U->>C: DEL evt:{eventId}:summary, PUBLISH evt:{eventId}:updates
  U-->>P: promoted id or null
  P-->>A: 200
  Note over P,A: 404 unknown id, wrong email or already cancelled. 503 when the DECR cannot reach Redis (transaction rolled back). The DECR stays inside the lock on purpose, after COMMIT a waitlist join could see a full counter while a seat is free.
```

### D5 — Search and event page (read path)

```mermaid
sequenceDiagram
  participant V as Visitor (React)
  participant P as Presentation
  participant U as Usecase SearchEvents / GetEvent
  participant C as Redis adapter
  participant R as Repository (pg)
  V->>P: GET /api/events?q=...&state=...&from=...&to=... or GET /api/events/:id
  P->>U: searchEvents(filters, cursor) or getEvent(id)
  U->>C: GET cached page or summary (timeout 100 ms)
  alt hit
    C-->>U: JSON
  else miss, timeout or Redis down
    U->>R: full-text query on title_tsv with filters, or load event and counts (indexed)
    U->>C: SET with TTL and jitter (errors ignored)
  end
  U-->>P: data (404 when the event id is unknown)
  P-->>V: 200
  V->>P: GET /api/events/:id/attendees?status=&cursor=
  P->>U: listAttendees(...)
  U->>R: keyset page by seq (never cached)
  P-->>V: 200 items (404 for an unknown event, 400 for a bad status or cursor)
```

### D6 — Near-realtime updates (SSE)

```mermaid
sequenceDiagram
  participant V as Visitor (React)
  participant P as Presentation (API instance)
  participant S as Usecase StreamUpdates
  participant C as Redis adapter
  participant U as Usecase SignUp / Cancel (any instance)
  V->>P: GET /api/events/:id/stream
  P->>S: streamUpdates(eventId, onMessage)
  S->>C: SUBSCRIBE evt:{eventId}:updates (one subscription per event per instance)
  P-->>V: 200 text/event-stream, heartbeat every 25 s (404 if event unknown)
  U->>C: PUBLISH counts after commit
  C-->>S: message
  S-->>P: onMessage(counts)
  P-->>V: event: seats, data: counts
  V->>P: GET /api/events/:id (refetch summary and lists)
  Note over S,C: Redis unreachable, the stream stays open with heartbeats only and the client keeps its last data
  Note over V,P: Client closes, unsubscribe when the last viewer of an event leaves. Reconnect, EventSource retries and the client refetches.
```

### D7 — Counter rebuild

```mermaid
sequenceDiagram
  participant U as Usecase SignUp / CancelSignUp
  participant C as Redis adapter
  participant R as Repository (pg)
  U->>C: take script returned -2 (key missing)
  alt key still missing
    U->>R: BEGIN, SELECT event FOR UPDATE, promote earliest waitlisted while confirmed < capacity and the waitlist is not empty, count confirmed
    U->>C: SET counter = count NX
    U->>R: COMMIT
  end
  U->>C: retry the take script (D2, D3)
```

## Failure and edge cases

- Event full: every further sign-up waitlists, and the waitlist has no upper limit.
- Duplicate email in the event, including a cancelled one: 409, counter restored, no row.
- Cancel with a wrong id or a wrong email: 404, nothing changes. Cancelling twice returns 404.
- Create event without the admin token: 401, nothing written.
- Redis down: reads served from Postgres, sign-up and cancel return 503 (R21).
- Redis restarted empty: the counter is rebuilt from Postgres before use (D7, residual risk A13).
- Postgres insert fails before COMMIT after the seat was taken: the seat is given back under the lock (D2, R15). An error at COMMIT has an unknown outcome, so the counter key is deleted and rebuilt, never decremented.
- Process crashes between taking the seat and the compensating `DECR`: the counter overstates by
  one until the key is rebuilt. The integration test asserts counter == confirmed count after a
  failure run.

## Concurrency

The seat decision is one atomic Redis Lua script (`INCR` only while the value is below the
capacity, else -1): no read-then-write, and overflow sign-ups never inflate the counter, so a
rejection always means the event really is full. The counter is therefore always between 0 and the
capacity. The slow paths
(waitlist join, cancel, promotion, counter rebuild) take the event row lock in Postgres, so they are
serialized per event. A freed seat with a non-empty waitlist is handed to the first waitlisted
person inside the same transaction, keeping the counter unchanged. Duplicate email is a unique
index, not an application check. A sign-up that fails after taking a seat gives it back under the same lock: it hands the seat to the first waitlisted person when there is a waitlist, so a free seat never sits next to a waiting person. The take script returns -2 when the counter key is missing, and the use case rebuilds it from Postgres under the lock and retries, so a lost key cannot oversell. When a counter change cannot be confirmed (COMMIT or give-back failure) the counter key is deleted so the next request rebuilds it from Postgres, instead of guessing with an undo. Cache invalidation and SSE publish run after commit. Isolation is
`READ COMMITTED`, and the lock and the constraint prevent the races. Reviewed by
`concurrency-reviewer`.
