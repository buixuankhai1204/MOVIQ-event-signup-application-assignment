import type { Event } from "../../domain/event.js";
import type { SearchFilters } from "../../domain/search.js";
import type { EventListItem, EventRepository, Page } from "../../usecase/ports.js";
import { decodeEventCursor, encodeCursor } from "./cursor.js";
import type { Queryable } from "./db.js";

interface EventRow {
  id: string;
  title: string;
  starts_at: Date;
  capacity: number;
  waitlist_count: number;
  created_at: Date;
}

const COLUMNS = "e.id, e.title, e.starts_at, e.capacity, e.waitlist_count, e.created_at";
const CURSOR_COLUMN = "e.starts_at::text AS starts_at_text";

function toEvent(row: EventRow): Event {
  return {
    id: row.id,
    title: row.title,
    startsAt: row.starts_at,
    capacity: row.capacity,
    waitlistCount: row.waitlist_count,
    createdAt: row.created_at,
  };
}

export function buildPrefixQuery(q: string): string | null {
  const tokens = q.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  if (tokens.length === 0) return null;
  return tokens.map((token) => `${token}:*`).join(" & ");
}

export function createEventRepository(db: Queryable): EventRepository {
  return {
    async insert(event) {
      await db.query(
        "INSERT INTO events (id, title, starts_at, capacity, waitlist_count, created_at) VALUES ($1, $2, $3, $4, $5, $6)",
        [event.id, event.title, event.startsAt, event.capacity, event.waitlistCount, event.createdAt],
      );
    },

    async findById(id) {
      const result = await db.query<EventRow>(`SELECT ${COLUMNS} FROM events e WHERE e.id = $1`, [id]);
      const row = result.rows[0];
      return row ? toEvent(row) : null;
    },

    async search(filters: SearchFilters, now: Date): Promise<Page<EventListItem>> {
      const params: unknown[] = [];
      const where: string[] = [];
      const add = (value: unknown): string => {
        params.push(value);
        return `$${String(params.length)}`;
      };

      if (filters.q !== undefined) {
        const tsquery = buildPrefixQuery(filters.q);
        if (tsquery === null) return { items: [], nextCursor: null };
        where.push(`e.title_tsv @@ to_tsquery('simple', ${add(tsquery)})`);
      }
      if (filters.state === "upcoming") where.push(`e.starts_at > ${add(now)}`);
      if (filters.state === "past") where.push(`e.starts_at <= ${add(now)}`);
      if (filters.state === "full") where.push("e.waitlist_count > 0");
      if (filters.from) where.push(`e.starts_at >= ${add(filters.from)}`);
      if (filters.to) where.push(`e.starts_at <= ${add(filters.to)}`);
      if (filters.cursor !== undefined) {
        const cursor = decodeEventCursor(filters.cursor);
        const startsAt = add(cursor.startsAt);
        const id = add(cursor.id);
        where.push(`(e.starts_at, e.id) > (${startsAt}::timestamptz, ${id}::uuid)`);
      }
      const limit = add(filters.limit + 1);

      const result = await db.query<EventRow & { confirmed_count: string; starts_at_text: string }>(
        `SELECT ${COLUMNS}, ${CURSOR_COLUMN},
                (SELECT count(*) FROM attendees a WHERE a.event_id = e.id AND a.status = 'confirmed') AS confirmed_count
           FROM events e
          ${where.length > 0 ? `WHERE ${where.join(" AND ")}` : ""}
          ORDER BY e.starts_at, e.id
          LIMIT ${limit}`,
        params,
      );

      const rows = result.rows.slice(0, filters.limit);
      const last = rows[rows.length - 1];
      const hasMore = result.rows.length > filters.limit;
      return {
        items: rows.map((row) => ({ event: toEvent(row), confirmedCount: Number(row.confirmed_count) })),
        nextCursor: hasMore && last ? encodeCursor([last.starts_at_text, last.id]) : null,
      };
    },

    async adjustWaitlistCount(eventId, delta) {
      await db.query("UPDATE events SET waitlist_count = waitlist_count + $2 WHERE id = $1", [eventId, delta]);
    },
  };
}
