# Note for interviewers: my AI workflow

This `.claude/` folder is **my own AI-assisted workflow**, not something generated for this
assignment. I built it on earlier projects and then **customised it again to fit this assignment**
(a small monolith: Node.js + TypeScript, React, Postgres via `pg`, Redis for caching, simple clean
architecture with domain, usecase, repository and presentation layers, unit tests and a few
Postgres integration tests, no E2E).

The brief encourages AI tools and asks how well I use them. This folder is how I use them: the
agents and skills below constrain what the AI builds and make it check its own work.

## What I changed for this assignment

- Removed everything tied to my older microservice setup (Go/Rust services, Kafka sagas, Kong, per-ticket
  Docker environments, Python helper scripts).
- Rewrote the remaining agents, skills and hooks for this stack and for the seat/waitlist problem.
- Kept the `/epic` then `/epic-run` flow, simplified: decisions come only from the brief in
  `README.md` plus assumptions written down in the spec.

## Contents

| Path | Purpose |
|---|---|
| `skills/epic`, `skills/epic-run` | Turn the brief into a reviewable spec (requirements, sequence diagrams, task plan), then build it task by task with agents after I approve. |
| `skills/testing`, `new-migration`, `add-caching`, `review-concurrency` | Conventions the AI must follow for tests, Postgres migrations, Redis caching, and seat race conditions. |
| `agents/implementer`, `verifier`, `spec-reviewer` | One agent builds a task, a different agent runs the checks, another reviews the spec, so nothing grades its own work. |
| `agents/code-reviewer`, `security-reviewer`, `concurrency-reviewer` | Read-only reviewers: correctness against the brief, SQL injection and XSS, overselling and double promotion. |
| `agents/unit-test-writer`, `integration-test-writer` | Write a few high-value tests only. |
| `hooks/clean-architecture-check.sh` | Blocks imports that break the layer rules (for example `pg` inside `domain`). |
| `hooks/pre-commit-check.sh` | Runs typecheck, lint and tests before a commit. |
| `settings.json` | Shared permissions (no force push, no push to `main`) and the hooks above. |

`settings.local.json` is my machine-local permission list and is not committed.

I am responsible for the final result. The AI usage notes in the root README describe where I
rejected or changed what the AI produced.
