import { randomUUID } from "node:crypto";
import { Redis } from "ioredis";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DuplicateEmailError } from "../../src/domain/errors.js";
import type { Event } from "../../src/domain/event.js";
import {
  createAttendeeRepository,
  createEventRepository,
  createPool,
  createUnitOfWork,
  runMigrations,
} from "../../src/repository/pg/index.js";
import { RedisReadCache, RedisSeatCounter, RedisUpdatePublisher, RedisUpdateSubscriber } from "../../src/repository/redis/index.js";
import { cancelSignUpUseCase } from "../../src/usecase/cancelSignUp.js";
import { summaryCacheKey, type SeatCounter, type SeatUpdate } from "../../src/usecase/ports.js";
import { signUpUseCase } from "../../src/usecase/signUp.js";

const dbUrl = process.env.TEST_DATABASE_URL ?? "postgres://seats:seats@localhost:5432/seats_test_T5";
if (!/test/i.test(new URL(dbUrl).pathname)) throw new Error("TEST_DATABASE_URL must point at a test database");
const redisUrl = process.env.REDIS_URL ?? "redis://localhost:6379/5";

let pool: pg.Pool;
let redis: Redis;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function latch() {
  let open: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open: () => { open(); } };
}

function wire(counter: SeatCounter = new RedisSeatCounter(redis)) {
  const events = createEventRepository(pool);
  const attendees = createAttendeeRepository(pool);
  const deps = {
    uow: createUnitOfWork(pool),
    counter,
    events,
    attendees,
    cache: new RedisReadCache(redis),
    publisher: new RedisUpdatePublisher(redis),
  };
  return {
    counter,
    signUp: signUpUseCase({ ...deps, clock: { now: () => new Date() }, ids: { next: () => randomUUID() } }),
    cancel: cancelSignUpUseCase(deps),
  };
}

async function makeEvent(capacity: number): Promise<Event> {
  const event: Event = {
    id: randomUUID(),
    title: "Concert",
    startsAt: new Date(Date.now() + 86_400_000),
    capacity,
    waitlistCount: 0,
    createdAt: new Date(),
  };
  await createEventRepository(pool).insert(event);
  await new RedisSeatCounter(redis).initIfMissing(event.id, 0);
  return event;
}

const email = (n: number | string) => `p${String(n)}@x.io`;

async function truth(eventId: string) {
  const confirmed = await createAttendeeRepository(pool).countConfirmed(eventId);
  const waitlisted = await pool.query<{ n: string }>(
    "SELECT count(*) AS n FROM attendees WHERE event_id = $1 AND status = 'waitlisted'",
    [eventId],
  );
  const counted = await pool.query<{ waitlist_count: number }>("SELECT waitlist_count FROM events WHERE id = $1", [eventId]);
  return {
    confirmed,
    waitlisted: Number(waitlisted.rows[0]?.n),
    waitlistCount: counted.rows[0]?.waitlist_count,
    counter: Number(await redis.get(`seats:{${eventId}}:taken`)),
  };
}

beforeAll(async () => {
  pool = createPool(dbUrl);
  await pool.query("DROP SCHEMA public CASCADE");
  await pool.query("CREATE SCHEMA public");
  await runMigrations(pool);
  redis = new Redis(redisUrl);
});

beforeEach(async () => {
  await pool.query("TRUNCATE attendees, events CASCADE");
  await redis.flushdb();
});

afterAll(async () => {
  await redis.flushdb();
  redis.disconnect();
  await pool.end();
});

describe("seats under concurrency", () => {
  it("20 parallel sign-ups on 5 seats then concurrent cancels keep counter, rows and queue consistent", async () => {
    const { signUp, cancel } = wire();
    const event = await makeEvent(5);

    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) => signUp(event.id, { name: `P${String(i)}`, email: email(i) })),
    );
    expect(results.filter((r) => r.status === "confirmed")).toHaveLength(5);
    expect(await truth(event.id)).toEqual({ confirmed: 5, waitlisted: 15, waitlistCount: 15, counter: 5 });

    const confirmed = results
      .map((r, i) => ({ id: r.attendeeId, i, status: r.status }))
      .filter((x) => x.status === "confirmed")
      .slice(0, 3);
    const waitingBefore = await createAttendeeRepository(pool).listPage(event.id, "waitlisted", 100);
    const waiting = waitingBefore.items.slice(-2).map((a) => ({
      id: a.id,
      i: results.findIndex((x) => x.attendeeId === a.id),
    }));
    const cancelled = await Promise.all(
      [...confirmed, ...waiting].map(({ id, i }) => cancel(event.id, id, email(i))),
    );
    const cancelledWaiting = new Set(waiting.map(({ id }) => id));
    const expectedPromoted = waitingBefore.items
      .filter((a) => !cancelledWaiting.has(a.id))
      .slice(0, 3)
      .map((a) => a.id);
    expect(cancelled.map((c) => c.promoted).filter((id) => id !== null).sort()).toEqual(
      [...expectedPromoted].sort(),
    );
    const nowConfirmed = await createAttendeeRepository(pool).listPage(event.id, "confirmed", 100);
    expect(nowConfirmed.items.map((a) => a.id)).toEqual(
      expect.arrayContaining(expectedPromoted),
    );

    expect(await truth(event.id)).toEqual({ confirmed: 5, waitlisted: 10, waitlistCount: 10, counter: 5 });
    const queue = await createAttendeeRepository(pool).listPage(event.id, "waitlisted", 100);
    expect(queue.items.map((a) => a.position)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("a sign-up queued behind an open cancel transaction is waitlisted once the cancel commits", async () => {
    const { signUp } = wire();
    const event = await makeEvent(1);
    const first = await signUp(event.id, { name: "A", email: email("a") });
    const second = await signUp(event.id, { name: "B", email: email("b") });
    expect(second.status).toBe("waitlisted");

    const holder = await pool.connect();
    let late: ReturnType<typeof signUp> | undefined;
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT id FROM events WHERE id = $1 FOR UPDATE", [event.id]);
      const attendees = createAttendeeRepository(holder);
      await attendees.markCancelled(first.attendeeId);
      const promoted = await attendees.promoteEarliestWaitlisted(event.id);
      await createEventRepository(holder).adjustWaitlistCount(event.id, -1);
      expect(promoted?.id).toBe(second.attendeeId);

      late = signUp(event.id, { name: "C", email: email("c") });
      late.catch(() => undefined);
      let queued = false;
      for (let i = 0; i < 100 && !queued; i++) {
        const waiting = await pool.query(
          "SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query ILIKE '%FOR UPDATE%'",
        );
        queued = (waiting.rowCount ?? 0) > 0;
        if (!queued) await sleep(50);
      }
      expect(queued).toBe(true);
      await holder.query("COMMIT");
    } finally {
      holder.release();
    }

    expect(await late).toMatchObject({ status: "waitlisted", position: 1 });
    expect(await truth(event.id)).toEqual({ confirmed: 1, waitlisted: 1, waitlistCount: 1, counter: 1 });
  });

  it("a failed sign-up that took a seat hands it to the person who waitlisted meanwhile", async () => {
    const real = new RedisSeatCounter(redis);
    const gate = { armed: false, taken: latch(), proceed: latch() };
    const counter: SeatCounter = {
      tryTake: async (id, capacity) => {
        const n = await real.tryTake(id, capacity);
        if (gate.armed) {
          gate.armed = false;
          gate.taken.open();
          await gate.proceed.opened;
        }
        return n;
      },
      release: (id) => real.release(id),
      restore: (id) => real.restore(id),
      drop: (id) => real.drop(id),
      exists: (id) => real.exists(id),
      initIfMissing: (id, v) => real.initIfMissing(id, v),
    };
    const { signUp, cancel } = wire(counter);
    const event = await makeEvent(1);
    const former = await signUp(event.id, { name: "D", email: email("d") });
    await cancel(event.id, former.attendeeId, email("d"));

    gate.armed = true;
    const failing = signUp(event.id, { name: "D again", email: email("d") });
    failing.catch(() => undefined);
    await gate.taken.opened;
    const waiter = await signUp(event.id, { name: "W", email: email("w") });
    expect(waiter).toMatchObject({ status: "waitlisted", position: 1 });
    gate.proceed.open();

    await expect(failing).rejects.toBeInstanceOf(DuplicateEmailError);
    const confirmed = await createAttendeeRepository(pool).listPage(event.id, "confirmed", 10);
    expect(confirmed.items.map((a) => a.id)).toEqual([waiter.attendeeId]);
    expect(await truth(event.id)).toEqual({ confirmed: 1, waitlisted: 0, waitlistCount: 0, counter: 1 });
  });

  it("a sign-up publishes the counts and clears the summary key", async () => {
    const { signUp } = wire();
    const event = await makeEvent(3);
    await redis.set(summaryCacheKey(event.id), "{}");
    const received: SeatUpdate[] = [];
    const off = await new RedisUpdateSubscriber(redis).subscribe(event.id, (u) => received.push(u));

    await signUp(event.id, { name: "A", email: email("a") });

    await expect.poll(() => received.length).toBe(1);
    expect(received[0]).toEqual({ eventId: event.id, confirmed: 1, seatsLeft: 2, waitlistLength: 0 });
    expect(await redis.exists(summaryCacheKey(event.id))).toBe(0);
    await off();
  });

  it("a duplicate email is a conflict and the counter still equals the confirmed count", async () => {
    const { signUp } = wire();
    const event = await makeEvent(3);
    await signUp(event.id, { name: "A", email: email("a") });

    await expect(signUp(event.id, { name: "A again", email: email("a").toUpperCase() })).rejects.toBeInstanceOf(DuplicateEmailError);

    expect(await truth(event.id)).toMatchObject({ confirmed: 1, counter: 1 });
  });

  it("with the counter key deleted the next sign-up rebuilds it from Postgres", async () => {
    const { signUp } = wire();
    const event = await makeEvent(2);
    await signUp(event.id, { name: "A", email: email("a") });
    await redis.del(`seats:{${event.id}}:taken`);

    expect(await signUp(event.id, { name: "B", email: email("b") })).toMatchObject({ status: "confirmed" });
    expect(await signUp(event.id, { name: "C", email: email("c") })).toMatchObject({ status: "waitlisted", position: 1 });

    expect(await truth(event.id)).toEqual({ confirmed: 2, waitlisted: 1, waitlistCount: 1, counter: 2 });
  });
});
