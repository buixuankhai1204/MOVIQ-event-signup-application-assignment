import { randomUUID } from "node:crypto";
import { Redis } from "ioredis";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RedisReadCache } from "../../src/repository/redis/readCache.js";
import { RedisSeatCounter } from "../../src/repository/redis/seatCounter.js";
import { RedisUpdatePublisher, RedisUpdateSubscriber } from "../../src/repository/redis/pubsub.js";
import type { SeatUpdate } from "../../src/usecase/ports.js";

const url = process.env.REDIS_URL ?? "redis://localhost:6379/4";
let redis: Redis;

beforeAll(() => {
  redis = new Redis(url);
});

afterAll(async () => {
  await redis.flushdb();
  redis.disconnect();
});

describe("redis adapters", () => {
  it("50 parallel tryTake calls on capacity 10 succeed exactly 10 times", async () => {
    const counter = new RedisSeatCounter(redis);
    const missing = randomUUID();
    expect(await counter.tryTake(missing, 10)).toBe(-2);
    await counter.release(missing);
    expect(await redis.exists(`seats:{${missing}}:taken`)).toBe(0);
    await counter.initIfMissing(missing, 0);
    await counter.release(missing);
    expect(await redis.get(`seats:{${missing}}:taken`)).toBe("0");

    const id = randomUUID();
    await counter.initIfMissing(id, 0);
    const results = await Promise.all(Array.from({ length: 50 }, () => counter.tryTake(id, 10)));
    expect(results.filter((r) => r > 0)).toHaveLength(10);
    expect(results.filter((r) => r === -1)).toHaveLength(40);
    expect(await redis.get(`seats:{${id}}:taken`)).toBe("10");
  });

  it("the cache fails open when Redis is unreachable", async () => {
    const dead = new Redis({
      host: "127.0.0.1",
      port: 1,
      lazyConnect: true,
      maxRetriesPerRequest: 0,
      enableOfflineQueue: false,
      retryStrategy: () => null,
    });
    dead.on("error", () => {});
    const errors: unknown[] = [];
    const key = `evt:${randomUUID()}:summary`;
    const cache = new RedisReadCache(dead, (e) => errors.push(e));
    expect(await cache.get(key)).toBeNull();
    await expect(cache.set(key, "{}", 15)).resolves.toBeUndefined();
    await expect(cache.del(key)).resolves.toBeUndefined();
    expect(errors.length).toBe(3);
    dead.disconnect();
  });

  it("a published message reaches two subscribers", async () => {
    const id = randomUUID();
    const a: SeatUpdate[] = [];
    const b: SeatUpdate[] = [];
    const subscriber = new RedisUpdateSubscriber(redis);
    const offA = await subscriber.subscribe(id, (u) => a.push(u));
    const offB = await subscriber.subscribe(id, (u) => b.push(u));
    const update = { eventId: id, confirmed: 3, seatsLeft: 2, waitlistLength: 1 };
    await new RedisUpdatePublisher(redis).publish(update);
    await expect.poll(() => a.length + b.length).toBe(2);
    expect(a[0]).toEqual(update);
    expect(b[0]).toEqual(update);
    await offA();
    await offB();
  });
});
