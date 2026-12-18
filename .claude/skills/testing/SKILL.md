---
name: testing
description: How tests are written in this Node/TypeScript + Postgres project — which tier a change needs (unit or integration), where files live, what each tier fakes, and the rules that keep the suite small. Load before writing or reviewing tests. E2E tests are out of scope.
---

# Testing

The brief asks for a few tests where they matter most, not full coverage. There are two tiers.

| Tier | Where | Fakes | Runs with |
|---|---|---|---|
| Unit | `tests/unit/` or next to the code | Nothing for domain; in-memory repository and fake transaction for use cases | `npm test` |
| Integration | `tests/integration/` | Nothing: real Postgres via `pg` | `npm run test:integration` |

No E2E or browser tests. Do not add them unless the brief changes.

## Choosing the tier

- Domain rule (capacity, waitlist order, duplicate email, date rule): unit, no mocks.
- Use case that orchestrates several steps and must roll back: unit with a fake transaction that
  records commit and rollback.
- SQL behaviour (unique constraint, `FOR UPDATE`, ordering of the waitlist query, rollback leaves
  no row): integration against the real database.
- Anything in React or Express routing: skip unless it hides a bug the other tiers cannot see.

## Rules

- Each test name states the rule it protects, for example "the last seat confirms and the next
  person waitlists".
- Do not mock `pg`. If a use case test needs the database to behave a certain way, that is an
  integration test.
- Inject the clock and id generator. Never mock `Date` globally.
- Keep the integration suite to about 4 to 6 tests. Truncate tables between tests; never point
  it at the development database. The database URL comes from `TEST_DATABASE_URL`.
- Delete tests that only restate the implementation.
- Keep the whole suite small: about 15 unit tests and about 12 integration tests for the epic. Most
  of them cover sign-up, the waitlist queue, cancel and promotion; skip tests for routes, getters
  and React screens unless one hides a bug nothing else can see.
- One behaviour per test, arranged as setup, one action, one assertion group. No shared mutable
  fixtures between tests.

## Why these tests

Capacity, promotion order and the duplicate-email rule are the places where a silent bug would
oversell an event or lose a waitlisted person. Those get tests. Everything else is covered by
reading the code and by the manual check in the README.
