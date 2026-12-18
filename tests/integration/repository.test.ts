import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Attendee } from "../../src/domain/attendee.js";
import { DuplicateEmailError } from "../../src/domain/errors.js";
import type { Event } from "../../src/domain/event.js";
import {
  createAttendeeRepository,
  createEventRepository,
  createPool,
  createUnitOfWork,
  runMigrations,
  runSeed,
} from "../../src/repository/pg/index.js";

const url = process.env.TEST_DATABASE_URL ?? "postgres://seats:seats@localhost:5432/seats_test_T3";
if (!/test/i.test(new URL(url).pathname)) throw new Error("TEST_DATABASE_URL must point at a test database");

let pool: pg.Pool;

function makeEvent(overrides: Partial<Event> = {}): Event {
  return {
    id: randomUUID(),
    title: "Test Event",
    startsAt: new Date(Date.now() + 86_400_000),
    capacity: 2,
    waitlistCount: 0,
    createdAt: new Date(),
    ...overrides,
  };
}

function makeAttendee(eventId: string, email: string, status: Attendee["status"] = "confirmed"): Attendee {
  return { id: randomUUID(), eventId, name: "Person", email, status, seq: 0, createdAt: new Date() };
}

function at<T>(items: T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error("missing item");
  return item;
}

async function reset(): Promise<void> {
  await pool.query("DROP SCHEMA public CASCADE");
  await pool.query("CREATE SCHEMA public");
  await runMigrations(pool);
}

beforeAll(async () => {
  pool = createPool(url);
  await reset();
});

beforeEach(async () => {
  await pool.query("TRUNCATE attendees, events CASCADE");
});

afterAll(async () => {
  await pool.end();
});

describe("postgres repository", () => {
  it("blocks a duplicate email, including a cancelled one, case-insensitively", async () => {
    const events = createEventRepository(pool);
    const attendees = createAttendeeRepository(pool);
    const event = makeEvent();
    await events.insert(event);
    const first = makeAttendee(event.id, "Ann@Example.com");
    await attendees.insert(first);
    await attendees.markCancelled(first.id);
    await expect(attendees.insert(makeAttendee(event.id, "ann@example.com"))).rejects.toBeInstanceOf(
      DuplicateEmailError,
    );
  });

  it("rolls back every write when the callback throws", async () => {
    const uow = createUnitOfWork(pool);
    const event = makeEvent();
    await createEventRepository(pool).insert(event);
    const attendee = makeAttendee(event.id, "rollback@example.com");
    await expect(
      uow.run(
        async (tx) => {
          await tx.attendees.insert(attendee);
          throw new Error("boom");
        },
        { lockEventId: event.id },
      ),
    ).rejects.toThrow("boom");
    const count = await pool.query<{ n: number }>("SELECT count(*)::int AS n FROM attendees");
    expect(count.rows[0]?.n).toBe(0);
  });

  it("holds the event row lock until the first transaction ends", async () => {
    const uow = createUnitOfWork(pool);
    const event = makeEvent();
    await createEventRepository(pool).insert(event);
    const order: string[] = [];
    let releaseFirst!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let firstHasLock!: () => void;
    const locked = new Promise<void>((resolve) => {
      firstHasLock = resolve;
    });

    const first = uow.run(
      async () => {
        firstHasLock();
        await gate;
        order.push("first done");
      },
      { lockEventId: event.id },
    );
    await locked;
    const second = uow.run(
      () => {
        order.push("second ran");
        return Promise.resolve();
      },
      { lockEventId: event.id },
    );
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(order).toEqual([]);
    releaseFirst();
    await Promise.all([first, second]);
    expect(order).toEqual(["first done", "second ran"]);
  });

  it("orders the waitlist by seq and recomputes positions after a waitlisted cancel", async () => {
    const events = createEventRepository(pool);
    const attendees = createAttendeeRepository(pool);
    const event = makeEvent({ capacity: 1 });
    await events.insert(event);
    await attendees.insert(makeAttendee(event.id, "holder@example.com"));
    const w = [1, 2, 3].map((n) => makeAttendee(event.id, `w${String(n)}@example.com`, "waitlisted"));
    for (const attendee of w) await attendees.insert(attendee);

    expect(await attendees.waitlistPosition(event.id, at(w, 2).id)).toBe(3);
    const page = await attendees.listPage(event.id, "waitlisted", 2);
    expect(page.items.map((item) => item.position)).toEqual([1, 2]);
    const next = await attendees.listPage(event.id, "waitlisted", 2, page.nextCursor ?? undefined);
    expect(next.items.map((item) => [item.email, item.position])).toEqual([["w3@example.com", 3]]);
    expect(next.nextCursor).toBeNull();

    await attendees.markCancelled(at(w, 0).id);
    expect(await attendees.waitlistPosition(event.id, at(w, 1).id)).toBe(1);
    expect(await attendees.waitlistPosition(event.id, at(w, 2).id)).toBe(2);
    const promoted = await attendees.promoteEarliestWaitlisted(event.id);
    expect(promoted?.email).toBe("w2@example.com");
    expect(promoted?.status).toBe("confirmed");
  });

  it("searches seeded events with filters and pagination, and seeds the sold-out event", async () => {
    await reset();
    await runSeed(pool);
    await runSeed(pool);
    const events = createEventRepository(pool);
    const attendees = createAttendeeRepository(pool);
    const now = new Date();

    const all = await events.search({ limit: 20 }, now);
    expect(all.items).toHaveLength(3);
    expect(all.items.map((i) => i.confirmedCount)).toEqual([20, 200, 5]);

    const byWord = await events.search({ limit: 20, q: "conc" }, now);
    expect(byWord.items.map((i) => i.event.title)).toEqual(["Summer Concert Night"]);
    const twoWords = await events.search({ limit: 20, q: "fan meet" }, now);
    expect(twoWords.items).toHaveLength(2);

    const full = await events.search({ limit: 20, state: "full" }, now);
    expect(full.items.map((i) => i.event.title)).toEqual(["Sold Out Fan Meeting"]);
    expect((await events.search({ limit: 20, state: "past" }, now)).items).toHaveLength(0);
    const ranged = await events.search(
      { limit: 20, from: new Date(now.getTime() + 15 * 86_400_000), to: new Date(now.getTime() + 25 * 86_400_000) },
      now,
    );
    expect(ranged.items.map((i) => i.event.title)).toEqual(["Summer Concert Night"]);

    const page1 = await events.search({ limit: 2 }, now);
    expect(page1.items).toHaveLength(2);
    expect(page1.nextCursor).not.toBeNull();
    const page2 = await events.search({ limit: 2, cursor: page1.nextCursor as string }, now);
    expect(page2.items.map((i) => i.event.title)).toEqual(["Sold Out Fan Meeting"]);
    expect(page2.nextCursor).toBeNull();

    const soldOut = at(full.items, 0).event;
    expect(soldOut.waitlistCount).toBe(3);
    expect(await attendees.countConfirmed(soldOut.id)).toBe(5);
    const waitlist = await attendees.listPage(soldOut.id, "waitlisted", 10);
    expect(waitlist.items).toHaveLength(3);
  });
});
