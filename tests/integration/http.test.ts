import { randomUUID } from "node:crypto";
import { Redis } from "ioredis";
import type pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/presentation/app.js";
import {
  createAttendeeRepository,
  createEventRepository,
  createPool,
  createUnitOfWork,
  runMigrations,
} from "../../src/repository/pg/index.js";
import {
  RedisReadCache,
  RedisSeatCounter,
  RedisUpdatePublisher,
  RedisUpdateSubscriber,
} from "../../src/repository/redis/index.js";
import { cancelSignUpUseCase } from "../../src/usecase/cancelSignUp.js";
import { createEventUseCase } from "../../src/usecase/createEvent.js";
import { getEventUseCase, listAttendeesUseCase } from "../../src/usecase/getEvent.js";
import { searchEventsUseCase } from "../../src/usecase/searchEvents.js";
import { signUpUseCase } from "../../src/usecase/signUp.js";
import { streamUpdatesUseCase } from "../../src/usecase/streamUpdates.js";

const dbUrl = process.env.TEST_DATABASE_URL ?? "postgres://seats:seats@localhost:5432/seats_test_T6";
if (!/test/i.test(new URL(dbUrl).pathname)) throw new Error("TEST_DATABASE_URL must point at a test database");
const redisUrl = process.env.REDIS_URL ?? "redis://localhost:6379/6";
const TOKEN = "test-admin-token";

let pool: pg.Pool;
let redis: Redis;

function buildApp(client: Redis) {
  const events = createEventRepository(pool);
  const attendees = createAttendeeRepository(pool);
  const uow = createUnitOfWork(pool);
  const counter = new RedisSeatCounter(client);
  const cache = new RedisReadCache(client);
  const publisher = new RedisUpdatePublisher(client);
  const clock = { now: () => new Date() };
  const ids = { next: () => randomUUID() };
  const seat = { uow, counter, events, attendees, cache, publisher, onSideEffectError: () => undefined };
  return createApp({
    adminToken: TOKEN,
    corsOrigin: "http://localhost:5173",
    log: () => undefined,
    createEvent: createEventUseCase({ uow, counter, clock, ids }),
    searchEvents: searchEventsUseCase({ events, cache, clock }),
    getEvent: getEventUseCase({ events, attendees, cache }),
    listAttendees: listAttendeesUseCase({ events, attendees }),
    signUp: signUpUseCase({ ...seat, clock, ids }),
    cancelSignUp: cancelSignUpUseCase(seat),
    streamUpdates: streamUpdatesUseCase({ events, subscriber: new RedisUpdateSubscriber(client) }),
  });
}

async function createEvent(app: ReturnType<typeof buildApp>, capacity: number): Promise<string> {
  const res = await request(app)
    .post("/api/events")
    .set("X-Admin-Token", TOKEN)
    .send({ title: "Concert", starts_at: new Date(Date.now() + 86_400_000).toISOString(), capacity });
  expect(res.status).toBe(201);
  return (res.body as { id: string }).id;
}

async function signUp(app: ReturnType<typeof buildApp>, eventId: string, n: number) {
  return request(app)
    .post(`/api/events/${eventId}/signups`)
    .send({ name: `Person ${String(n)}`, email: `p${String(n)}@x.io` });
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

describe("HTTP API", () => {
  it("rejects event creation without the admin token and writes nothing (R22)", async () => {
    const app = buildApp(redis);
    const body = { title: "Concert", starts_at: new Date(Date.now() + 86_400_000).toISOString(), capacity: 5 };

    const missing = await request(app).post("/api/events").send(body);
    const wrong = await request(app).post("/api/events").set("X-Admin-Token", "nope").send(body);

    expect(missing.status).toBe(401);
    expect(wrong.status).toBe(401);
    const rows = await pool.query<{ n: string }>("SELECT count(*) AS n FROM events");
    expect(rows.rows[0]?.n).toBe("0");
  });

  it("answers 404 to a cancel with the wrong email, then cancels with the right one (R20)", async () => {
    const app = buildApp(redis);
    const eventId = await createEvent(app, 2);
    const signed = await signUp(app, eventId, 1);
    expect(signed.status).toBe(201);
    const { attendeeId } = signed.body as { attendeeId: string };

    const wrong = await request(app)
      .post(`/api/events/${eventId}/signups/${attendeeId}/cancel`)
      .send({ email: "someone-else@x.io" });
    expect(wrong.status).toBe(404);

    const right = await request(app)
      .post(`/api/events/${eventId}/signups/${attendeeId}/cancel`)
      .send({ email: "P1@x.io" });
    expect(right.status).toBe(200);
    expect(right.body).toMatchObject({ promoted: null });
  });

  it("shows seats left, 3 attendees and the waitlist in order on the event page (R3)", async () => {
    const app = buildApp(redis);
    const eventId = await createEvent(app, 3);
    for (let n = 1; n <= 5; n += 1) expect((await signUp(app, eventId, n)).status).toBe(201);

    const page = await request(app).get(`/api/events/${eventId}`);

    expect(page.status).toBe(200);
    const body = page.body as {
      event: { seatsLeft: number; waitlistLength: number };
      confirmed: { items: { name: string }[] };
      waitlist: { items: { name: string; position: number }[] };
    };
    expect(body.event.seatsLeft).toBe(0);
    expect(body.event.waitlistLength).toBe(2);
    expect(body.confirmed.items.map((a) => a.name)).toEqual(["Person 1", "Person 2", "Person 3"]);
    expect(body.waitlist.items.map((a) => [a.name, a.position])).toEqual([
      ["Person 4", 1],
      ["Person 5", 2],
    ]);
    expect(JSON.stringify(page.body)).not.toContain("@x.io");
  });

  it("still returns 200 on GET /api/events/:id with Redis unreachable (R13)", async () => {
    const eventId = await createEvent(buildApp(redis), 3);
    const dead = new Redis("redis://127.0.0.1:1/0", {
      lazyConnect: true,
      maxRetriesPerRequest: 0,
      enableOfflineQueue: false,
      retryStrategy: () => null,
    });
    dead.on("error", () => undefined);

    const res = await request(buildApp(dead)).get(`/api/events/${eventId}`);

    expect(res.status).toBe(200);
    expect((res.body as { event: { id: string } }).event.id).toBe(eventId);
    dead.disconnect();
  });

  it("serves 200 sequential cache-hit reads with p95 below 300 ms (R16)", async () => {
    const app = buildApp(redis);
    const eventId = await createEvent(app, 10);
    for (let n = 1; n <= 12; n += 1) await signUp(app, eventId, n);
    expect((await request(app).get(`/api/events/${eventId}`)).status).toBe(200);

    const timings: number[] = [];
    for (let i = 0; i < 200; i += 1) {
      const start = performance.now();
      const res = await request(app).get(`/api/events/${eventId}`);
      timings.push(performance.now() - start);
      expect(res.status).toBe(200);
    }

    timings.sort((a, b) => a - b);
    expect(timings[Math.ceil(timings.length * 0.95) - 1]).toBeLessThan(300);
  });
});
