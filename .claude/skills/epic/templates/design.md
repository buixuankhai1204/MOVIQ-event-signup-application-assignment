# Design: <title>

## Stack and layers

- Backend: Node.js + TypeScript, Express for HTTP. Layers: `src/domain`, `src/usecase`,
  `src/repository`, `src/presentation`. Dependencies point inward (see the `clean-architecture-check` hook).
- Frontend: React + TypeScript under `web/`, calling the HTTP API only.
- Data: Postgres through the `pg` driver (source of truth). Schema changes are numbered SQL files in `db/migrations/`.
- Redis: seat counter per ticket area (`INCR`), cached event reads (see the `add-caching` skill), and pub/sub for SSE.
- Realtime: SSE from the API to React.

## Data model

| Table | Columns (key ones) | Constraints and indexes |
|---|---|---|
| events | id uuid, title text, starts_at timestamptz, capacity int | `CHECK (capacity >= 0)` |
| attendees | id uuid, event_id uuid, name text, email text, status text, created_at timestamptz | `UNIQUE (event_id, email)`, index `(event_id, status, created_at, id)` |

## Routes

| Method | Path | Request | Success | Errors | Requirements |
|---|---|---|---|---|---|
| POST | /api/events | title, starts_at, capacity | 201 event | 400 validation | R1 |
| GET | /api/events/:id | — | 200 event with seats_left, attendees, waitlist | 404 | R2 |
| POST | /api/events/:id/signups | name, email | 201 `{status: confirmed}` or `{status: waitlisted, position}` | 400, 409 duplicate email | R3, R4 |
| DELETE | /api/events/:id/signups/:attendeeId | — | 200 `{promoted: attendeeId or null}` | 404 | R5 |

## Flows

Each flow is one sequence diagram. Name the layer that owns each step. Every arrow that a task
builds is listed in tasks.md under its "Diagram steps".

### D1 — Create event

```mermaid
sequenceDiagram
  participant O as Organizer (React)
  participant P as Presentation (Express)
  participant U as Usecase CreateEvent
  participant R as Repository (pg)
  O->>P: POST /api/events
  P->>U: createEvent(input)
  U->>R: insertEvent(event)
  R-->>U: ok
  U-->>P: event
  P-->>O: 201 event
```

### D2 — Sign up (confirmed or waitlisted)

```mermaid
sequenceDiagram
  participant A as Attendee (React)
  participant P as Presentation
  participant U as Usecase SignUp
  participant R as Repository (pg)
  A->>P: POST /api/events/:id/signups
  P->>U: signUp(eventId, name, email)
  U->>R: BEGIN; SELECT event FOR UPDATE
  U->>R: count confirmed; insert attendee (confirmed or waitlisted)
  U->>R: COMMIT
  U-->>P: confirmed or waitlisted position
  P-->>A: 201
```

### D3 — Cancel and promote

```mermaid
sequenceDiagram
  participant A as Attendee (React)
  participant P as Presentation
  participant U as Usecase CancelSignUp
  participant R as Repository (pg)
  A->>P: DELETE /api/events/:id/signups/:attendeeId
  P->>U: cancel(eventId, attendeeId)
  U->>R: BEGIN; SELECT event FOR UPDATE; mark cancelled
  U->>R: if was confirmed: promote earliest waitlisted
  U->>R: COMMIT
  U-->>P: promoted id or null
  P-->>A: 200
```

### D4 — Event page with cache

```mermaid
sequenceDiagram
  participant A as Visitor (React)
  participant P as Presentation
  participant U as Usecase GetEvent
  participant C as Redis
  participant R as Repository (pg)
  A->>P: GET /api/events/:id
  P->>U: getEvent(id)
  U->>C: GET event:{id}:summary (timeout 100 ms)
  alt hit
    C-->>U: summary
  else miss or Redis error
    U->>R: load event, counts, lists
    U->>C: SET with TTL (ignore errors)
  end
  U-->>P: event page data
  P-->>A: 200
```

## Failure and edge cases

- Capacity 0: every sign-up waitlists.
- Duplicate email for the same event: 409, no row written (unique constraint).
- Cancel of a waitlisted attendee: no promotion.
- Redis down: event page still served from Postgres.

## Concurrency

Sign-up and cancel each run in one transaction and lock the event row before counting. Cache
invalidation runs after commit. Reviewed by `concurrency-reviewer`.
