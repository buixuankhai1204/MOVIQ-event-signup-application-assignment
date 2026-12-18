# Seats: system design

This document describes the system as built: what it is made of, how the parts talk to each other,
which guarantees it gives and which mechanism backs each one, how it fails, and how it grows. The
diagrams are Mermaid and render on GitHub. The reasoning behind the main choices is in
[README.md](../README.md) (assumptions, trade-offs) and the epic spec in
[docs/epics/1-seat-signup-waitlist](epics/1-seat-signup-waitlist/).

Contents: [1 Drivers](#1-what-drives-the-design) · [2 Context](#2-system-context) ·
[3 Containers](#3-containers-and-deployment) · [4 Backend layers](#4-backend-layers) ·
[5 Data](#5-data-model) · [6 Flows](#6-core-flows) · [7 Consistency](#7-consistency-model) ·
[8 Failure modes](#8-failure-modes) · [9 Scaling](#9-scaling-path) · [10 Extensions](#10-extension-points) ·
[11 Decisions](#11-decisions-and-what-they-cost)

## 1. What drives the design

| Driver (from the brief and the assumptions) | Design response |
|---|---|
| Events of 10,000 seats, room to grow to 100,000 | The seat decision is one O(1) Redis script, independent of capacity. Lists are paginated. |
| High consistency on sign-up, no oversell and no double promotion | Postgres is the source of truth. Redis gates admission atomically. Slow paths serialize on a row lock. A unique index stops duplicates. |
| Read heavy, about 100 reads per write, search under 300 ms | Redis read cache (15 s event page, 30 s search), indexed Postgres queries, keyset pagination. |
| Near-realtime seat changes | Server-Sent Events fed by Redis pub/sub, counts only. |
| No specific seats | One capacity number per event. No areas, no seat map. |
| Simple to run and to reason about | A monolith with clean layers, four containers, one command. |

## 2. System context

```mermaid
flowchart LR
  visitor["Visitor (browser)"]
  admin["Admin (browser)"]
  seats["Seats<br/>event sign-up with waitlist"]
  mail["Email provider<br/>(planned)"]
  visitor -- "search, sign up, cancel,<br/>watch seats live" --> seats
  admin -- "create events<br/>(shared admin token)" --> seats
  seats -. "confirmation and promotion emails<br/>(planned, see section 10)" .-> mail
```

There are two kinds of user and no accounts. The admin proves themselves with a shared token. A
visitor is identified inside one event by their email.

## 3. Containers and deployment

`docker compose up --build` starts four containers on one network. Only `web` is meant to be the
entry point. Every host port is bound to `127.0.0.1` by default.

```mermaid
flowchart LR
  browser["Browser"]
  subgraph compose["Docker Compose network"]
    web["web<br/>nginx, unprivileged<br/>static React app and /api proxy"]
    api["api<br/>Node 22, Express, non-root<br/>migrations then server"]
    pg[("postgres 16<br/>named volume pgdata")]
    redis[("redis 7<br/>counter, cache, pub/sub")]
  end
  browser -- "HTTP and SSE :8080" --> web
  web -- "proxy /api to :3000<br/>SSE route unbuffered, 1 h timeout" --> api
  api -- "SQL (pg pool)" --> pg
  api -- "commands" --> redis
  api -- "SUBSCRIBE (own connection)" --> redis
```

| Container | Responsibility | Notes |
|---|---|---|
| `web` | Serves the built SPA with an SPA fallback, proxies `/api/`, adds security headers | The SSE location has buffering off and a one-hour read timeout. Other `/api/` calls time out after 30 s. Body limit 32 KB. |
| `api` | All business logic, stateless | Healthcheck on `GET /api/events`. Applies migrations on start and loads sample events when `SEED_ON_START=true`. |
| `postgres` | System of record | Healthcheck with `pg_isready`. |
| `redis` | Seat counter, read cache, pub/sub | Healthcheck with `redis-cli ping`. No persistence tuning or auth in the demo setup. |

`api` waits for healthy `postgres` and `redis`, and `web` waits for a healthy `api`. The `api`
process uses two Redis connections: one for commands (no offline queue, so a dead Redis fails fast)
and one dedicated to subscriptions.

## 4. Backend layers

The backend is a modular monolith in clean-architecture layers. Dependencies point inward: the
domain knows nothing, use cases know only the domain and the ports they define, and drivers live
only in the adapters and the composition root. A hook in `.claude/` enforces this when files are
written.

```mermaid
flowchart TB
  subgraph presentation["Presentation (src/presentation)"]
    http["Express routes, input parsing,<br/>admin token check, error mapping, SSE"]
  end
  subgraph usecase["Use cases (src/usecase)"]
    uc["createEvent, searchEvents, getEvent,<br/>listAttendees, signUp, cancelSignUp,<br/>streamUpdates"]
    ports["Ports (interfaces)<br/>EventRepository, AttendeeRepository, UnitOfWork,<br/>SeatCounter, ReadCache, UpdatePublisher,<br/>UpdateSubscriber, Clock, IdGenerator"]
  end
  subgraph domain["Domain (src/domain)"]
    dom["Event and attendee rules, validation,<br/>search filters, error types"]
  end
  subgraph adapters["Adapters (src/repository)"]
    pgad["pg: repositories, unit of work<br/>(transaction and row lock), migrations"]
    rdad["redis: Lua seat counter, read cache,<br/>publisher, subscriber"]
  end
  http --> uc
  uc --> dom
  uc --> ports
  pgad -. implements .-> ports
  rdad -. implements .-> ports
```

The composition root (`src/index.ts`) sits outside these layers: it builds the Postgres pool and the
two Redis connections, creates the adapters, hands them to the use cases and mounts the routes.
It is the only place that knows every concrete class.

Why it matters here: the hard part (seat logic) is plain TypeScript against interfaces, so it is
unit tested with in-memory fakes (fast, no infrastructure). The integration tests then prove what
fakes cannot: SQL constraints, the Lua script and the races, against real Postgres and Redis.

## 5. Data model

```mermaid
erDiagram
  EVENTS ||--o{ ATTENDEES : "has"
  EVENTS {
    uuid id PK
    text title
    timestamptz starts_at
    int capacity "1 to 100000"
    int waitlist_count "changed only under the event lock"
    tsvector title_tsv "generated, GIN index"
    timestamptz created_at
  }
  ATTENDEES {
    uuid id PK
    uuid event_id FK
    text name
    text email "unique per event, case-insensitive"
    text status "confirmed, waitlisted, cancelled"
    bigint seq "identity, defines waitlist order"
    timestamptz created_at
  }
```

Indexes: `events (starts_at, id)` for keyset pagination, `events GIN (title_tsv)` for full-text
prefix search, `attendees UNIQUE (event_id, lower(email))` (cancelled rows count, so a cancelled
person cannot sign up again), `attendees (event_id, status, seq)` for ordered attendee and waitlist
pages. A waitlist position is the number of waitlisted rows of the event with a smaller `seq`, plus
one.

An attendee moves through three states and never comes back from `cancelled`:

```mermaid
stateDiagram-v2
  [*] --> confirmed: sign up, a seat is free
  [*] --> waitlisted: sign up, event is full
  waitlisted --> confirmed: promoted when a seat frees
  confirmed --> cancelled: cancel
  waitlisted --> cancelled: cancel
  cancelled --> [*]
```

Redis keys. The event id is a hash tag (`{...}`) so that all keys of one event land on the same
slot if Redis Cluster is introduced, which keeps the Lua scripts valid.

| Key | Holds | Lifetime | Written by |
|---|---|---|---|
| `seats:{eventId}:taken` | Number of confirmed attendees, between 0 and capacity | No TTL. Rebuilt from Postgres when missing | The take and release scripts, rebuild |
| `evt:{eventId}:summary` | Event page summary, no personal data | 15 s plus jitter, deleted after every change | Read path, after-commit hook |
| `events:search:<hash>` | One page of search results | 30 s plus jitter, not invalidated | Read path |
| channel `evt:{eventId}:updates` | `{eventId, confirmed, seatsLeft, waitlistLength}` | Pub/sub, not stored | After-commit hook |

## 6. Core flows

### 6.1 Sign up

A seat is decided by one atomic Redis script, outside any database lock. Only when the event looks
full does the request fall back to a locked slow path in Postgres.

```mermaid
sequenceDiagram
  participant C as Client
  participant A as API (signUp)
  participant R as Redis
  participant P as Postgres
  C->>A: POST /api/events/:id/signups
  A->>P: read event and capacity
  A->>R: take script (increment only below capacity)
  alt seat taken (value 1 to capacity)
    A->>P: insert attendee as confirmed, commit
    alt insert fails before commit (for example duplicate email)
      A->>P: lock event, give the seat back (promote first waitlisted or release)
      A-->>C: 409
    else outcome after the insert is unknown
      A->>R: delete the counter key (next request rebuilds it)
      A-->>C: 500
    else committed
      A->>R: delete summary key, publish counts
      A-->>C: 201 confirmed
    end
  else full (-1)
    A->>P: lock event row
    A->>R: take script again under the lock
    alt a seat was freed meanwhile
      A->>P: insert confirmed, commit
    else still full
      A->>P: insert waitlisted, waitlist_count + 1, commit
    end
    A->>R: delete summary key, publish counts
    A-->>C: 201 confirmed or waitlisted with position
  else key missing (-2)
    A->>P: lock event, rebuild counter from the confirmed count
    A->>R: retry the take
  end
  Note over A,R: Redis unreachable on the take: 503 and nothing is written
```

Why two takes: the first one decides the common case without touching the database lock. The second
one runs under the lock, so a cancel that freed a seat a moment ago cannot leave a seat empty next to
a waiting person.

### 6.2 Cancel and promotion

```mermaid
sequenceDiagram
  participant C as Client
  participant A as API (cancelSignUp)
  participant R as Redis
  participant P as Postgres
  C->>A: POST /api/events/:id/signups/:attendeeId/cancel with email
  A->>P: find attendee by id, event and email
  Note over A,P: any mismatch or an already cancelled attendee is the same 404
  A->>P: lock event row, mark attendee cancelled
  alt was confirmed and the waitlist is not empty
    A->>P: promote the earliest waitlisted (order by seq), waitlist_count - 1
    Note over A,R: counter unchanged, the seat is handed over
  else was confirmed and the waitlist is empty
    A->>R: release script (decrement, never below 0)
  else was waitlisted
    A->>P: waitlist_count - 1
  end
  A->>P: commit
  Note over A,R: if anything fails after the release, delete the counter key so it is rebuilt
  A->>R: delete summary key, publish counts
  A-->>C: 200 with the promoted attendee id or null
```

### 6.3 Reads and live updates

Reads use a cache-aside pattern and fail open to Postgres. Live updates travel by pub/sub, so any
API instance that handles a change reaches the viewers connected to any other instance.

```mermaid
sequenceDiagram
  participant V as Viewer (browser)
  participant A1 as API instance 1
  participant A2 as API instance 2
  participant R as Redis
  participant P as Postgres
  V->>A1: GET /api/events/:id/stream
  A1->>R: SUBSCRIBE evt:{id}:updates (one subscription per event per instance)
  A1-->>V: text/event-stream with a heartbeat every 25 s
  Note over A2,P: a sign-up or cancel commits on instance 2
  A2->>R: PUBLISH counts after commit
  R-->>A1: message
  A1-->>V: event seats with counts only
  V->>A1: GET /api/events/:id (refetch)
  A1->>R: read cached summary (100 ms timeout)
  alt hit
    R-->>A1: summary
  else miss, timeout or Redis down
    A1->>P: indexed queries
    A1->>R: store with TTL and jitter (errors ignored)
  end
  A1-->>V: 200 summary
  V->>A1: GET /api/events/:id/attendees (never cached, personal data)
```

The stream carries counts only. Names and emails are never pushed: the browser refetches the lists
over the normal API.

## 7. Consistency model

These are the invariants the system protects and the mechanism behind each.

| Invariant | Guarded by |
|---|---|
| Confirmed attendees never exceed capacity | The take script increments only below the capacity, so the counter is capped and overflow requests never inflate it. The counter equals the confirmed rows. |
| One sign-up per email per event | `UNIQUE (event_id, lower(email))` in Postgres, not an application check. A violation becomes a 409 and the taken seat is given back. |
| No free seat while someone is waiting | Cancel hands the seat to the first waitlisted person in the same transaction. A failed sign-up gives its seat back the same way. The counter rebuild also promotes while a seat is free. |
| Waitlist order is stable | `seq` is a database identity. Waitlisted rows are inserted under the event lock, so `seq` order equals lock order. |
| Nobody is promoted twice | Cancel and promotion run under the event row lock, one at a time per event. |
| Live messages leak nothing | The payload type has ids and counts only. |

Each hazard and its defence:

| Hazard | Defence |
|---|---|
| Many parallel sign-ups for the last seat | The Lua script is atomic: exactly the capacity succeed, the rest get -1. |
| A cancel racing a waitlist join | Both take the event row lock. The joiner takes the seat again under the lock, so it is confirmed if the cancel freed one first. |
| Two concurrent cancels | Serialized by the event row lock. A repeated cancel finds a cancelled row and gets a 404. |
| Insert fails after a seat was taken | Give-back under the event lock: promote the first waitlisted person, otherwise release the seat. |
| Outcome of a commit is unknown | Delete the counter key and rebuild it from Postgres, never guess with an undo. |
| Counter key lost (restart, eviction) | The take script returns -2. The use case rebuilds under the event lock, then retries. |
| Cached summary is stale | It is deleted after every commit that changes it. If that delete fails it lives at most 15 s. |

Isolation level is `READ COMMITTED`. The correctness comes from the lock, the unique index and the
atomic script, not from the isolation level. Nothing slow (email, HTTP) runs while the event lock is
held.

Accepted gaps, stated openly (README assumption A13): a cancel whose Redis release is applied but
whose reply is lost leaves the counter one seat low until the next rebuild, and fast-path sign-ups
that are in flight while a key is deleted are not counted by that rebuild. Both need a lost Redis
reply or a failing commit, and both are the reason a reconciliation job is on the list of next steps.

## 8. Failure modes

| Failure | What users see | Why it is safe |
|---|---|---|
| Redis down | Search and event pages still work from Postgres. Sign-up, and a cancel that frees a seat, return 503. Cancelling a waitlisted spot, or a cancel that promotes someone, still works. Live updates stop and the stream keeps sending heartbeats. | Fail closed on admission so seats are never oversold, fail open on reads. |
| Redis restarts empty | Nothing visible. | The first request per event rebuilds the counter from Postgres under the event lock. |
| Postgres down | Reads served from a warm cache until the TTL ends, then errors. Writes fail with a generic error. | Postgres is the source of truth, so there is no write path around it. |
| API instance dies mid-request | The client sees a failed request. | The counter can overstate by one until the key is rebuilt. That direction is safe (it can refuse, not oversell). |
| Pub/sub message lost | A viewer misses one update. | The client refetches on every message and on reconnect, so the next change corrects the view. |
| `web` or `api` restarts | Short interruption, EventSource reconnects by itself. | The API is stateless. Migrations and the seed are idempotent and run on every start. |

## 9. Scaling path

Today: one `api` process, a default-sized connection pool, one Redis, one Postgres. That is enough
for the demo and for events of a few thousand seats. The design does not need to change shape to go
further:

```mermaid
flowchart LR
  subgraph now["Now"]
    n1["browser"] --> n2["web (nginx)"] --> n3["api x1"]
    n3 --> n4[("postgres")]
    n3 --> n5[("redis")]
  end
  subgraph later["Toward 100,000 seats per event"]
    l1["browser"] --> l2["CDN and load balancer"] --> l3["web x N"]
    l3 --> l4["api x N (stateless)"]
    l4 --> l5[("postgres primary")]
    l5 --> l6[("read replica<br/>lists and search")]
    l4 --> l7[("redis with replica<br/>and failover")]
    l4 -. "connection pooling" .-> l5
  end
```

| Pressure | First thing that gives | Next step |
|---|---|---|
| Sign-up bursts on one event | The slow path, but only while the event is full (it serializes on the event row) | It is already the minority path. Keep the lock section short. Pool sizing and PgBouncer. |
| Redis throughput | Not a concern at this scale: the script is O(1) | Replica and failover for availability. A cluster stays compatible because of the `{eventId}` hash tag. |
| Read traffic (about 100 to 1) | Postgres search and attendee pages | Raise cache TTLs, add a read replica, CDN for static assets. |
| Live connections | Open SSE connections per `api` instance (no cap yet) | Connection cap and rate limiting, more instances. One Redis subscription per event per instance keeps fan-out cheap. |
| Large attendee lists | Page size | Lists are already keyset paginated at 50 per page. |

Not measured: the 100,000-seat path is designed for, not load-tested. The only latency check is a
smoke test on cache hits against the seeded data.

## 10. Extension points

The planned features slot into the existing structure without changing the core:

- **Email after a successful sign-up or a promotion.** The after-commit hook that deletes the cache
  key and publishes counts is the right place. Send through an outbox table written in the same
  transaction, and a worker that retries, so an email is never sent for a rolled-back change and
  never runs under the event lock.

```mermaid
sequenceDiagram
  participant A as API (use case)
  participant P as Postgres
  participant W as Outbox worker (new)
  participant M as Email provider
  A->>P: commit sign-up and an outbox row in one transaction
  W->>P: poll unsent outbox rows
  W->>M: send email
  alt sent
    W->>P: mark row sent
  else failed
    W->>P: keep the row and retry with backoff
  end
```

- **A password for an event, and authentication.** These are presentation and use-case concerns: a
  hashed password per event checked in the sign-up and attendee routes, and accounts with login
  replacing the shared admin token and the email-as-identity rule. The seat logic does not change.
  Cancelling should then rely on the signed-in user instead of an id plus an email.
- **Redis hardening.** Replication or Sentinel, persistence and authentication for Redis, plus a
  reconciliation job that compares each counter with its confirmed rows and repairs drift.

## 11. Decisions and what they cost

| Decision | Why | Cost |
|---|---|---|
| Redis Lua script as the admission gate, Postgres as the truth | O(1) decision that does not lock the database, even for 100,000 seats | A second store that can disagree, a single point of failure, more to run. Details in the README. |
| Event row lock for the slow paths | Serializes promotion and keeps the waitlist exact | Contention on one row, only while an event is full |
| Unique index for duplicate emails | The database enforces it, whatever the application or Redis do | A cancelled person can never sign up again (a product rule that was chosen) |
| SSE with counts only, clients refetch | No personal data on the stream, simple to scale with pub/sub | One refetch per message per viewer |
| One capacity per event, no areas | The seat decision stays one number | No seat maps or price tiers |
| Fail closed on admission, fail open on reads | Never oversell, keep browsing alive | Sign-ups stop while Redis is down |
| Clean layers with ports | Seat logic is unit tested without infrastructure | A little more indirection than a single file |
