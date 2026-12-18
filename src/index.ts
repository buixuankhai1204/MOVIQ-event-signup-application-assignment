import { randomUUID } from "node:crypto";
import process from "node:process";
import { pathToFileURL } from "node:url";
import type { Express } from "express";
import { Redis } from "ioredis";
import { createApp } from "./presentation/app.js";
import {
  createAttendeeRepository,
  createEventRepository,
  createPool,
  createUnitOfWork,
  requireDatabaseUrl,
} from "./repository/pg/index.js";
import {
  RedisReadCache,
  RedisSeatCounter,
  RedisUpdatePublisher,
  RedisUpdateSubscriber,
} from "./repository/redis/index.js";
import { cancelSignUpUseCase } from "./usecase/cancelSignUp.js";
import { createEventUseCase } from "./usecase/createEvent.js";
import { getEventUseCase, listAttendeesUseCase } from "./usecase/getEvent.js";
import { searchEventsUseCase } from "./usecase/searchEvents.js";
import { signUpUseCase } from "./usecase/signUp.js";
import { streamUpdatesUseCase } from "./usecase/streamUpdates.js";

export interface Env {
  DATABASE_URL: string;
  REDIS_URL?: string;
  ADMIN_TOKEN?: string;
  WEB_ORIGIN?: string;
  log?: (line: string) => void;
}

export function buildDeps(env: Env): { app: Express; close: () => Promise<void> } {
  const pool = createPool(env.DATABASE_URL);
  const redisUrl = env.REDIS_URL ?? "redis://localhost:6379/0";
  const redis = new Redis(redisUrl, { maxRetriesPerRequest: 1, enableOfflineQueue: false });
  redis.on("error", () => undefined);
  const subscriberRedis = new Redis(redisUrl, { enableOfflineQueue: true });
  subscriberRedis.on("error", () => undefined);

  const events = createEventRepository(pool);
  const attendees = createAttendeeRepository(pool);
  const uow = createUnitOfWork(pool);
  const counter = new RedisSeatCounter(redis);
  const cache = new RedisReadCache(redis);
  const publisher = new RedisUpdatePublisher(redis);
  const subscriber = new RedisUpdateSubscriber(subscriberRedis);
  const clock = { now: () => new Date() };
  const ids = { next: () => randomUUID() };
  const seat = { uow, counter, events, attendees, cache, publisher };

  const app = createApp({
    adminToken: env.ADMIN_TOKEN ?? "",
    corsOrigin: env.WEB_ORIGIN ?? "http://localhost:5173",
    log: env.log,
    createEvent: createEventUseCase({ uow, counter, clock, ids }),
    searchEvents: searchEventsUseCase({ events, cache, clock }),
    getEvent: getEventUseCase({ events, attendees, cache }),
    listAttendees: listAttendeesUseCase({ events, attendees }),
    signUp: signUpUseCase({ ...seat, clock, ids }),
    cancelSignUp: cancelSignUpUseCase(seat),
    streamUpdates: streamUpdatesUseCase({ events, subscriber }),
  });

  const close = async (): Promise<void> => {
    subscriberRedis.disconnect();
    redis.disconnect();
    await pool.end();
  };
  return { app, close };
}

function main(): void {
  const { app, close } = buildDeps({
    DATABASE_URL: requireDatabaseUrl(),
    REDIS_URL: process.env.REDIS_URL,
    ADMIN_TOKEN: process.env.ADMIN_TOKEN,
    WEB_ORIGIN: process.env.WEB_ORIGIN,
  });
  const port = Number(process.env.PORT ?? 3000);
  const server = app.listen(port, () => {
    process.stdout.write(`api listening on ${String(port)}\n`);
  });

  let stopping = false;
  const shutdown = () => {
    if (stopping) return;
    stopping = true;
    server.close(() => {
      void close().finally(() => process.exit(0));
    });
    server.closeAllConnections();
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
