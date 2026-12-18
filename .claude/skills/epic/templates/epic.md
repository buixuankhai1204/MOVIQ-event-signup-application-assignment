---
id: <n>-<slug>
title: <title>
status: draft            # draft | in-review | approved | running | integrating | done
merge_policy: human      # human: user merges epic/<id> into main | auto: merge when integration passes and the main checkout is clean on main
approved_by:             # filled by /epic-run
approved_at:             # filled by /epic-run (UTC ISO-8601)
approved_spec_sha:       # filled by /epic-run
---

# <title>

## Goal

<Two or three sentences, from the brief in README.md. Say who uses it and what changes for them.>

## Scope

In: <the brief items this epic delivers>
Out: <what is explicitly not built, e.g. E2E tests, login, email sending>

## Requirements

Each requirement is one EARS sentence that a test can prove. Use "When ... the system shall ..." or
"While ... the system shall ..." or "The system shall ...".

| ID | Requirement (EARS) | Proven by (tier and assertion) |
|---|---|---|
| R1 | When an organizer submits a title, date and time, and a positive whole-number capacity, the system shall create the event. | unit: `createEvent` accepts valid input and rejects capacity 0 |
| R2 | <...> | <...> |

## Assumptions

Every default chosen without asking the user. Each has a one-line reason.

- A1: <e.g. no login: an attendee is identified by email within one event.>

## Open questions

Questions the design depends on. `/epic-run` refuses to start while any is unanswered.

- Q1: <question> (default if unanswered: <default>)

## Review log

- <date>: <what changed after spec review or user comments>
