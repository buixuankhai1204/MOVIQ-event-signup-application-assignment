# My AI workflow

This `.claude/` folder is **my own AI-assisted workflow**, customised to this assignment: a small
monolith with Node.js + TypeScript, React, Postgres via `pg`, Redis for caching, and simple clean
architecture (domain, usecase, repository, presentation).

The brief asks how well I use AI tools, not whether I do. These settings are the answer: they keep
the AI fast but accountable.

## What makes it strong

- **Spec first, with a human gate.** `/epic` turns the brief into requirements (one testable
  sentence each), sequence diagrams and a task plan. Nothing is built until I approve by running
  `/epic-run`, and requirements are frozen after that.
- **Nothing grades its own work.** One agent builds a task, a different agent runs the checks, and
  separate reviewers judge it. A check that did not run counts as incomplete, never as a pass.
- **Reviewers aimed at the real risks.** `concurrency-reviewer` hunts overselling and double
  promotion in sign-up, cancel and waitlist promotion. `security-reviewer` checks parameterised SQL,
  input validation, XSS and personal data in logs.
- **Architecture enforced, not just documented.** A hook blocks imports that break the layer rules,
  for example `pg` inside `domain`, the moment a file is written.
- **Quality gate on every commit.** A hook runs typecheck, lint and tests before a commit goes through.
- **Small, deliberate tests.** Unit tests for capacity, waitlist order and duplicate email;
  a handful of integration tests against real Postgres for constraints, locking and rollback. No E2E,
  by choice.
- **Seat logic by construction.** Skills prescribe a row lock before counting, a unique constraint for
  duplicate email, cache invalidation after commit, and a 20-parallel-sign-ups test.
- **Safe by default.** No force push, no push to `main`, no reading `.env`; the epic flow never
  switches my checkout and works only in isolated worktrees.
- **Cheap to run.** Agents pass ids and paths instead of copied text, run in parallel without
  overlapping files, and use separate test databases so parallel runs never collide.
- **Resumable.** Task state lives in `tasks.md` and git branches, so a run can stop and continue.

## Map

| Path | Purpose |
|---|---|
| `skills/epic`, `skills/epic-run` | Spec-first flow: brief to approved spec to built tasks |
| `skills/testing`, `new-migration`, `add-caching`, `review-concurrency` | Conventions for tests, Postgres migrations, Redis caching, seat races |
| `agents/implementer`, `verifier`, `spec-reviewer` | Build, check, and review the spec as separate roles |
| `agents/code-reviewer`, `security-reviewer`, `concurrency-reviewer` | Read-only reviewers |
| `agents/unit-test-writer`, `integration-test-writer` | A few high-value tests only |
| `hooks/` | Layer rules on write, quality gate on commit |
| `settings.json` | Shared permissions and hook wiring |

I am responsible for the final result. The AI usage notes in the root README describe where I
rejected or changed what the AI produced.
