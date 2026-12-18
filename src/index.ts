import { randomUUID } from "node:crypto";
import process from "node:process";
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

function main(): void {
  const pool = createPool(requireDatabaseUrl());
  const redis = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379/0", {
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
  });
  redis.on("error", () => undefined);

  const events = createEventRepository(pool);
  const attendees = createAttendeeRepository(pool);
  const uow = createUnitOfWork(pool);
  const counter = new RedisSeatCounter(redis);
  const cache = new RedisReadCache(redis);
  const publisher = new RedisUpdatePublisher(redis);
  const subscriber = new RedisUpdateSubscriber(redis);
  const clock = { now: () => new Date() };
  const ids = { next: () => randomUUID() };
  const seat = { uow, counter, events, attendees, cache, publisher };

  const app = createApp({
    adminToken: process.env.ADMIN_TOKEN ?? "",
    corsOrigin: process.env.WEB_ORIGIN ?? "http://localhost:5173",
    createEvent: createEventUseCase({ uow, counter, clock, ids }),
    searchEvents: searchEventsUseCase({ events, cache, clock }),
    getEvent: getEventUseCase({ events, attendees, cache }),
    listAttendees: listAttendeesUseCase({ events, attendees }),
    signUp: signUpUseCase({ ...seat, clock, ids }),
    cancelSignUp: cancelSignUpUseCase(seat),
    streamUpdates: streamUpdatesUseCase({ events, subscriber }),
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
      void Promise.allSettled([pool.end(), redis.quit()]).then(() => process.exit(0));
    });
    server.closeAllConnections();
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main();
