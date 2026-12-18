# Design: Seats — event signup with waitlist

## Stack and layers

- Backend: Node.js + TypeScript, Express for HTTP, one process (monolith), stateless so several
  instances can run behind a load balancer. Layers: `src/domain`, `src/usecase`, `src/repository`,
  `src/presentation`. Dependencies point inward (see the `clean-architecture-check` hook).
- Frontend: React + TypeScript under `web/`, calling the HTTP API and one SSE stream.
- Data: Postgres through the `pg` driver (source of truth). Schema changes are numbered SQL files
  in `db/migrations/`.
- Redis (`ioredis`, behind ports in `src/usecase/ports.ts`; adapters in `src/repository/`):
  seat counter per ticket area, cached reads, pub/sub for SSE.
- Realtime: SSE from the API to React (`text/event-stream`).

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
| events | id uuid, title text, starts_at timestamptz, created_at timestamptz | index `(starts_at, id)`; index `(lower(title) text_pattern_ops, starts_at)` for prefix search |
| ticket_areas | id uuid, event_id uuid → events, name text, capacity int | `CHECK (capacity BETWEEN 1 AND 100000)`, `UNIQUE (event_id, name)`, index `(event_id)` |
| attendees | id uuid, event_id uuid, area_id uuid → ticket_areas, name text, email text, status text (`confirmed`, `waitlisted`, `cancelled`), seq bigint identity, created_at timestamptz | partial `UNIQUE (event_id, lower(email)) WHERE status <> 'cancelled'`; index `(area_id, status, seq)`; index `(event_id, status, seq)` |

`seq` gives a deterministic waitlist order. Position = number of waitlisted rows in the area with a
smaller `seq`, plus 1.

Redis keys (the `{eventId}` hash tag keeps one event's keys on one cluster slot later):

| Key | Value | Notes |
|---|---|---|
| `seats:{eventId}:<areaId>:taken` | integer = confirmed count | no TTL; rebuilt from Postgres when missing |
| `evt:{eventId}:summary` | JSON, no personal data | TTL 60 s + jitter; deleted after commit |
| `events:list:<hash of q+cursor+limit>` | JSON page | TTL 30 s + jitter; short TTL, no per-event invalidation |
| channel `evt:{eventId}:updates` | JSON counts | published after commit |

## Routes

| Method | Path | Request | Success | Errors | Requirements |
|---|---|---|---|---|---|
| POST | /api/events | title, starts_at, areas[{name, capacity}] | 201 event with areas | 400 validation | R1 |
| GET | /api/events | query `q`, `limit`, `cursor` | 200 `{items, nextCursor}` | 400 | R2, R12, R15 |
| GET | /api/events/:id | — | 200 event, areas with seats_left and waitlist_length | 404 | R3, R12, R15 |
| GET | /api/events/:id/attendees | query `area`, `status` (confirmed or waitlisted), `limit`, `cursor` | 200 `{items (with position for waitlist), nextCursor}` | 400, 404 | R3 |
| POST | /api/events/:id/signups | areaId, name, email | 201 `{attendeeId, status: confirmed}` or `{attendeeId, status: waitlisted, position}` | 400, 404, 409 duplicate email, 503 Redis down | R4, R5, R6, R7, R13, R14, R18 |
| DELETE | /api/events/:id/signups/:attendeeId | — | 200 `{promoted: attendeeId or null}` | 404, 503 | R8, R9, R10, R16, R18 |
| GET | /api/events/:id/stream | — | 200 SSE `seats` events with counts | 404 | R11, R17 |

## Flows

### D1 — Create event

```mermaid
sequenceDiagram
  participant O as Organizer (React)
  participant P as Presentation (Express)
  participant U as Usecase CreateEvent
  participant R as Repository (pg)
  participant C as Redis adapter
  O->>P: POST /api/events
  P->>U: createEvent(input)
  U->>U: validate (domain rules)
  U->>R: BEGIN; insert event and areas; COMMIT
  U->>C: SET seats:{eventId}:<areaId>:taken 0 for each area (NX)
  U-->>P: event
  P-->>O: 201 event
  Note over U,C: a failed counter SET is logged and ignored: D7 rebuilds the counter lazily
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
  P->>U: signUp(eventId, areaId, name, email)
  U->>R: read area and capacity (404 if event or area unknown)
  U->>C: INCR seats:{eventId}:<areaId>:taken (D7 rebuild first if key missing)
  C-->>U: n (n <= capacity)
  Note over U,C: Redis unreachable on INCR: 503, nothing written
  U->>R: BEGIN; insert attendee confirmed; COMMIT
  alt insert fails (duplicate email or error)
    U->>C: DECR seats:{eventId}:<areaId>:taken
    U-->>P: 409 or error
    P-->>A: 409 or 500
  else committed
    U->>C: DEL evt:{eventId}:summary; PUBLISH evt:{eventId}:updates
    U-->>P: confirmed
    P-->>A: 201 confirmed
  end
```

### D3 — Sign up, area full (waitlist)

```mermaid
sequenceDiagram
  participant A as Attendee (React)
  participant P as Presentation
  participant U as Usecase SignUp
  participant C as Redis adapter
  participant R as Repository (pg)
  A->>P: POST /api/events/:id/signups
  P->>U: signUp(eventId, areaId, name, email)
  U->>R: read area and capacity (404 if unknown)
  U->>C: INCR seats counter
  C-->>U: n (n > capacity)
  U->>C: DECR (undo)
  U->>R: BEGIN; SELECT area FOR UPDATE
  U->>C: INCR again under the lock
  alt a seat was freed meanwhile (n <= capacity)
    U->>R: insert attendee confirmed; COMMIT
  else still full
    U->>C: DECR (undo)
    U->>R: insert attendee waitlisted; compute position; COMMIT
  end
  U->>C: DEL evt:{eventId}:summary; PUBLISH evt:{eventId}:updates
  U-->>P: confirmed or waitlisted position
  P-->>A: 201
  Note over U,C: Redis unreachable: 503, nothing written. Duplicate email: DECR if incremented, 409. Redis failure under the lock: roll back and return 503.
```

### D4 — Cancel and promote

```mermaid
sequenceDiagram
  participant A as Attendee (React)
  participant P as Presentation
  participant U as Usecase CancelSignUp
  participant R as Repository (pg)
  participant C as Redis adapter
  A->>P: DELETE /api/events/:id/signups/:attendeeId
  P->>U: cancel(eventId, attendeeId)
  U->>C: EXISTS seats counter (D7 rebuild if missing)
  U->>R: BEGIN; SELECT area FOR UPDATE; mark attendee cancelled
  alt attendee was confirmed and waitlist not empty
    U->>R: promote earliest waitlisted (ORDER BY seq LIMIT 1) to confirmed
    Note over U,C: counter unchanged: the freed seat is handed over, so a new sign-up cannot take it
  else attendee was confirmed and waitlist empty
    U->>C: DECR seats counter (inside the lock, after the row update)
  else attendee was waitlisted
    Note over U: no promotion, no counter change
  end
  U->>R: COMMIT
  Note over U,C: if COMMIT fails after the DECR, INCR to undo it
  U->>C: DEL evt:{eventId}:summary; PUBLISH evt:{eventId}:updates
  U-->>P: promoted id or null
  P-->>A: 200
  Note over P,A: 404 unknown or already cancelled id. 503 when the DECR cannot reach Redis (transaction rolled back). The DECR stays inside the lock on purpose: if it ran after COMMIT, a waitlist join could see a full counter while a seat is free.
```

### D5 — Event list and event page (read path)

```mermaid
sequenceDiagram
  participant V as Visitor (React)
  participant P as Presentation
  participant U as Usecase GetEvent / SearchEvents
  participant C as Redis adapter
  participant R as Repository (pg)
  V->>P: GET /api/events?q=... or GET /api/events/:id
  P->>U: searchEvents(q, cursor) or getEvent(id)
  U->>C: GET cached page or summary (timeout 100 ms)
  alt hit
    C-->>U: JSON
  else miss, timeout or Redis down
    U->>R: query events, areas, counts (indexed)
    U->>C: SET with TTL and jitter (errors ignored)
  end
  U-->>P: data (404 when the event id is unknown)
  P-->>V: 200
  V->>P: GET /api/events/:id/attendees?area=&status=&cursor=
  P->>U: listAttendees(...)
  U->>R: keyset page by seq (never cached)
  P-->>V: 200 items
```

### D6 — Near-realtime updates (SSE)

```mermaid
sequenceDiagram
  participant V as Visitor (React)
  participant P as Presentation (API instance)
  participant C as Redis adapter
  participant S as Usecase StreamUpdates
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
  Note over S,C: Redis unreachable: the stream stays open with heartbeats only, and the client keeps its last data
  Note over V,P: Client closes: unsubscribe when the last viewer of an event leaves. Reconnect: EventSource retries, client refetches.
```

### D7 — Counter rebuild

```mermaid
sequenceDiagram
  participant U as Usecase SignUp / CancelSignUp
  participant C as Redis adapter
  participant R as Repository (pg)
  U->>C: EXISTS seats counter
  alt key missing
    U->>R: BEGIN; SELECT area FOR UPDATE; count confirmed
    U->>C: SET counter = count NX
    U->>R: COMMIT
  end
  U->>C: continue with INCR (D2, D3)
```

## Failure and edge cases

- Capacity or area full: every further sign-up waitlists; waitlist has no upper limit.
- Duplicate email in the event: 409, counter restored, no row (partial unique index).
- Cancel of a waitlisted person: no promotion; cancelling twice returns 404.
- Redis down: reads served from Postgres; sign-up and cancel return 503 (assumption A6, Q3).
- Redis restarted empty: counters rebuilt from Postgres before use (D7, residual risk A13).
- Postgres insert fails after `INCR`: `DECR` compensates (D2, R14).
- Process crashes between `INCR` and the compensating `DECR`: the counter overstates by one until
  the key is rebuilt. The integration test asserts counter == confirmed count after a failure run.

## Concurrency

The seat decision is one atomic Redis `INCR`: no read-then-write on the counter. The slow paths
(waitlist join, cancel, promotion, counter rebuild) take the ticket area row lock in Postgres, so
they are serialized per area. A freed seat with a non-empty waitlist is handed to the first
waitlisted person inside the same transaction, keeping the counter unchanged. Duplicate email is a
partial unique index, not an application check. Cache invalidation and SSE publish run after
commit. Isolation is `READ COMMITTED`; the lock and the constraint prevent the races. Reviewed by
`concurrency-reviewer`.
