import http from "node:http";
import type { AddressInfo } from "node:net";
import { Redis } from "ioredis";
import type pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createPool, runMigrations } from "../../src/repository/pg/index.js";
import { buildDeps } from "../../src/index.js";

const dbUrl = process.env.TEST_DATABASE_URL ?? "postgres://seats:seats@localhost:5432/seats_test_T6";
if (!/test/i.test(new URL(dbUrl).pathname)) throw new Error("TEST_DATABASE_URL must point at a test database");
const redisUrl = process.env.REDIS_URL ?? "redis://localhost:6379/6";
const TOKEN = "test-admin-token";

let pool: pg.Pool;
let redis: Redis;

const closers: (() => Promise<void>)[] = [];

function buildApp(url: string = redisUrl) {
  const { app, close } = buildDeps({
    DATABASE_URL: dbUrl,
    REDIS_URL: url,
    ADMIN_TOKEN: TOKEN,
    log: () => undefined,
  });
  closers.push(close);
  return app;
}

function waitForSeatsEvent(port: number, eventId: string): Promise<{ ready: Promise<void>; seats: Promise<string>; close: () => void }> {
  return new Promise((resolveOuter, rejectOuter) => {
    let markReady: () => void = () => undefined;
    let gotSeats: (data: string) => void = () => undefined;
    const ready = new Promise<void>((r) => { markReady = r; });
    const seats = new Promise<string>((r) => { gotSeats = r; });
    const req = http.get({ port, path: `/api/events/${eventId}/stream` }, (res) => {
      let buffer = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => {
        buffer += chunk;
        if (buffer.includes(": connected")) markReady();
        const match = /event: seats\ndata: (.*)\n\n/.exec(buffer);
        if (match?.[1]) gotSeats(match[1]);
      });
      resolveOuter({ ready, seats, close: () => { req.destroy(); } });
    });
    req.on("error", (err) => { rejectOuter(err); });
  });
}

const within = <T>(promise: Promise<T>, ms: number): Promise<T> =>
  Promise.race([
    promise,
    new Promise<never>((_, reject) => setTimeout(() => { reject(new Error("timed out")); }, ms)),
  ]);

async function subscribed(eventId: string): Promise<void> {
  for (;;) {
    const reply = (await redis.pubsub("NUMSUB", `evt:{${eventId}}:updates`)) as [string, number];
    if (reply[1] > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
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
  await Promise.all(closers.splice(0).map((close) => close()));
  await redis.flushdb();
  redis.disconnect();
  await pool.end();
});

describe("HTTP API", () => {
  it("rejects event creation without the admin token and writes nothing (R22)", async () => {
    const app = buildApp();
    const body = { title: "Concert", starts_at: new Date(Date.now() + 86_400_000).toISOString(), capacity: 5 };

    const missing = await request(app).post("/api/events").send(body);
    const wrong = await request(app).post("/api/events").set("X-Admin-Token", "nope").send(body);

    expect(missing.status).toBe(401);
    expect(wrong.status).toBe(401);
    const rows = await pool.query<{ n: string }>("SELECT count(*) AS n FROM events");
    expect(rows.rows[0]?.n).toBe("0");
  });

  it("answers 404 to a cancel with the wrong email, then cancels with the right one (R20)", async () => {
    const app = buildApp();
    const eventId = await createEvent(app, 2);
    const server = app.listen(0);
    const port = (server.address() as AddressInfo).port;
    const stream = await waitForSeatsEvent(port, eventId);
    await within(stream.ready, 5000);
    await within(subscribed(eventId), 5000);
    const signed = await signUp(app, eventId, 1);
    const data = await within(stream.seats, 5000);
    stream.close();
    server.closeAllConnections();
    server.close();
    expect(JSON.parse(data)).toEqual({ eventId, confirmed: 1, seatsLeft: 1, waitlistLength: 0 });
    expect(data).not.toMatch(/Person|@x\.io/);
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
    const app = buildApp();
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
    const eventId = await createEvent(buildApp(), 3);
    const res = await request(buildApp("redis://127.0.0.1:1/0")).get(`/api/events/${eventId}`);

    expect(res.status).toBe(200);
    expect((res.body as { event: { id: string } }).event.id).toBe(eventId);
  });

  it("serves 200 sequential cache-hit reads with p95 below 300 ms (R16)", async () => {
    const app = buildApp();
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
