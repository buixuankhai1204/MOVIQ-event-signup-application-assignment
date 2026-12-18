# Tasks: <title>

Each task is one branch `task/<id>/T<k>` cut from `epic/<id>`, merged back with `--no-ff` once it
passes. Tests are part of each task. Max 8 tasks; more means two epics.

## Plan

| ID | Title | Depends on | Wave | Size | Model | Status | Requirements | Diagram steps | Files (owned) | Skill | Verify | Test DB / Redis DB | Reviewers |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| T1 | Scaffold: TS backend, React web, compose, scripts | — | 1 | M | sonnet | pending | — | — | package.json, tsconfig.json, docker-compose.yml, src/, web/ | none | `npm run typecheck`, `npm run lint`, `npm test` | — | code-reviewer |
| T2 | Domain and create-event | T1 | 2 | S | sonnet | pending | R1 | D1 | src/domain/**, src/usecase/createEvent.ts | testing | `npm test` | — | code-reviewer |
| T3 | Postgres repository and migrations | T1 | 2 | M | sonnet | pending | R1, R3, R5 | D1, D2, D3 | db/migrations/**, src/repository/** | new-migration, testing | `npm run test:integration` | seats_test_T3 / db 3 | code-reviewer, concurrency-reviewer |
| T4 | Sign-up and cancel with waitlist | T2, T3 | 3 | M | sonnet | pending | R3, R4, R5 | D2, D3 | src/usecase/signUp.ts, src/usecase/cancelSignUp.ts | review-concurrency, testing | `npm test`, `npm run test:integration` | seats_test_T4 / db 4 | code-reviewer, concurrency-reviewer |
| T5 | HTTP API | T4 | 4 | M | sonnet | pending | R1–R5 | D1–D3 | src/presentation/** | testing | `npm test`, `npm run test:integration` | — | code-reviewer, security-reviewer |
| T6 | Redis cache for event page | T5 | 5 | S | sonnet | pending | R2 | D4 | src/repository/cache*.ts, src/usecase/getEvent.ts | add-caching | `npm test`, `npm run test:integration` | Redis db 6 | code-reviewer |
| T7 | React pages: create, event page, sign up, cancel | T5 | 5 | M | sonnet | pending | R1–R5 | — | web/** | none | `npm run typecheck --workspace web`, `npm test --workspace web` | — | code-reviewer |
| T8 | Seed data, README run instructions | T6, T7 | 6 | S | sonnet | pending | — | — | README.md, db/seed.sql | none | `docker compose up -d` then the README steps | — | code-reviewer |

Wave = 1 + the highest wave among its dependencies. Tasks with the same wave can run in parallel
if their "Files (owned)" do not overlap.

## Dependency flowchart

```mermaid
flowchart LR
  T1 --> T2
  T1 --> T3
  T2 --> T4
  T3 --> T4
  T4 --> T5
  T5 --> T6
  T5 --> T7
  T6 --> T8
  T7 --> T8
```

## Task details

### T1 — Scaffold

Acceptance: `npm run typecheck`, `npm run lint` and `npm test` exist and pass on an empty suite;
`docker compose up -d postgres redis` starts both services; `web/` builds.

<one paragraph per task: what it builds, the decisions it must follow, what is out of scope>

## Change log

- <date>: <what changed and why>
