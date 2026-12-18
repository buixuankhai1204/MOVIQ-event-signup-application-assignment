---
name: new-migration
description: Author a Postgres schema migration for this project as a numbered SQL file in db/migrations, with an up and a down section, indexes on foreign keys and lookup columns, and a note on how to reverse it. Use whenever a table, column, index or constraint is added or changed.
---

# New migration

## File convention

- Location: `db/migrations/`.
- Name: `NNNN_short_description.sql`, numbered sequentially (`0001_init.sql`, `0002_add_waitlist_position.sql`).
- Each file has two marked sections:

```sql
-- up
CREATE TABLE attendees (
  id          uuid PRIMARY KEY,
  event_id    uuid NOT NULL REFERENCES events (id),
  name        text NOT NULL,
  email       text NOT NULL,
  status      text NOT NULL CHECK (status IN ('confirmed', 'waitlisted', 'cancelled')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, email)
);
CREATE INDEX attendees_event_status_created_idx ON attendees (event_id, status, created_at, id);

-- down
DROP TABLE attendees;
```

Applied migrations are never edited. A fix is a new migration.

## Rules

1. Every foreign key has an index on the referencing column (`event_id` above).
2. Every column used in a list filter or ordering has an index that covers it. For the waitlist,
   that is `(area_id, status, created_at, id)`.
3. Uniqueness that the brief depends on is a database constraint, not only an application check.
   The duplicate-email rule is `UNIQUE (event_id, email)` (partial: not cancelled).
4. Use `uuid` primary keys generated in the domain. Use `timestamptz` for all times, stored in UTC.
   Store ticket-area capacity as `integer` with a `CHECK (capacity >= 0)`.
5. Prefer additive changes. Renaming or dropping a column that the running code still reads needs
   two steps: add the new column and backfill, then remove the old one in a later migration.
6. Large-table index builds would use `CREATE INDEX CONCURRENTLY` outside a transaction. The
   project's data is small, so a normal `CREATE INDEX` is acceptable; say so in the file header.
7. Each migration states how to reverse it in the `down` section. If it cannot be reversed without
   data loss, say so in a comment.

## Checklist before committing

- [ ] Numbered after the highest existing migration.
- [ ] `up` and `down` both present and tested locally against the docker compose database.
- [ ] New foreign keys and filter columns are indexed.
- [ ] Uniqueness rules are constraints.
- [ ] Repository code and tests match the new schema.
