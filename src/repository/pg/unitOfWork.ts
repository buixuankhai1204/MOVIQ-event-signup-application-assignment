import type pg from "pg";
import { NotFoundError } from "../../domain/errors.js";
import type { UnitOfWork } from "../../usecase/ports.js";
import { createAttendeeRepository } from "./attendeeRepository.js";
import { createEventRepository } from "./eventRepository.js";

export function createUnitOfWork(pool: pg.Pool): UnitOfWork {
  return {
    async run(fn, options) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        if (options?.lockEventId !== undefined) {
          const locked = await client.query("SELECT id FROM events WHERE id = $1 FOR UPDATE", [options.lockEventId]);
          if (locked.rowCount === 0) throw new NotFoundError("event");
        }
        const result = await fn({
          events: createEventRepository(client),
          attendees: createAttendeeRepository(client),
        });
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
  };
}
