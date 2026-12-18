import type { Attendee, AttendeeStatus } from "../../domain/attendee.js";
import { DuplicateEmailError } from "../../domain/errors.js";
import type { AttendeeRepository } from "../../usecase/ports.js";
import { decodeSeqCursor, encodeCursor } from "./cursor.js";
import type { Queryable } from "./db.js";

interface AttendeeRow {
  id: string;
  event_id: string;
  name: string;
  email: string;
  status: AttendeeStatus;
  seq: string;
  created_at: Date;
  position?: string;
}

const COLUMNS = "id, event_id, name, email, status, seq, created_at";
const UNIQUE_VIOLATION = "23505";

function toAttendee(row: AttendeeRow): Attendee {
  return {
    id: row.id,
    eventId: row.event_id,
    name: row.name,
    email: row.email,
    status: row.status,
    seq: Number(row.seq),
    createdAt: row.created_at,
  };
}

export function createAttendeeRepository(db: Queryable): AttendeeRepository {
  return {
    async insert(attendee) {
      try {
        await db.query(
          "INSERT INTO attendees (id, event_id, name, email, status, created_at) VALUES ($1, $2, $3, $4, $5, $6)",
          [attendee.id, attendee.eventId, attendee.name, attendee.email, attendee.status, attendee.createdAt],
        );
      } catch (error) {
        if ((error as { code?: string }).code === UNIQUE_VIOLATION) throw new DuplicateEmailError();
        throw error;
      }
    },

    async findByIdAndEmail(eventId, attendeeId, email) {
      const result = await db.query<AttendeeRow>(
        `SELECT ${COLUMNS} FROM attendees WHERE event_id = $1 AND id = $2 AND lower(email) = lower($3)`,
        [eventId, attendeeId, email],
      );
      const row = result.rows[0];
      return row ? toAttendee(row) : null;
    },

    async countConfirmed(eventId) {
      const result = await db.query<{ count: string }>(
        "SELECT count(*) AS count FROM attendees WHERE event_id = $1 AND status = 'confirmed'",
        [eventId],
      );
      return Number(result.rows[0]?.count ?? 0);
    },

    async waitlistPosition(eventId, attendeeId) {
      const result = await db.query<{ position: string }>(
        `SELECT count(*) + 1 AS position
           FROM attendees
          WHERE event_id = $1 AND status = 'waitlisted'
            AND seq < (SELECT seq FROM attendees WHERE id = $2 AND event_id = $1)`,
        [eventId, attendeeId],
      );
      return Number(result.rows[0]?.position ?? 1);
    },

    async listPage(eventId, status, limit, cursor) {
      const params: unknown[] = [eventId, status];
      let after = "";
      if (cursor !== undefined) {
        params.push(decodeSeqCursor(cursor));
        after = "WHERE seq > $3::bigint";
      }
      params.push(limit + 1);
      const result = await db.query<AttendeeRow>(
        `SELECT * FROM (
           SELECT ${COLUMNS}, row_number() OVER (ORDER BY seq) AS position
             FROM attendees
            WHERE event_id = $1 AND status = $2
         ) ranked
         ${after}
         ORDER BY seq
         LIMIT $${String(params.length)}`,
        params,
      );
      const rows = result.rows.slice(0, limit);
      const last = rows[rows.length - 1];
      return {
        items: rows.map((row) => ({
          ...toAttendee(row),
          ...(status === "waitlisted" ? { position: Number(row.position) } : {}),
        })),
        nextCursor: result.rows.length > limit && last ? encodeCursor(last.seq) : null,
      };
    },

    async markCancelled(attendeeId) {
      await db.query("UPDATE attendees SET status = 'cancelled' WHERE id = $1", [attendeeId]);
    },

    async promoteEarliestWaitlisted(eventId) {
      const result = await db.query<AttendeeRow>(
        `UPDATE attendees SET status = 'confirmed'
          WHERE id = (
            SELECT id FROM attendees
             WHERE event_id = $1 AND status = 'waitlisted'
             ORDER BY seq LIMIT 1
          )
          RETURNING ${COLUMNS}`,
        [eventId],
      );
      const row = result.rows[0];
      return row ? toAttendee(row) : null;
    },
  };
}
