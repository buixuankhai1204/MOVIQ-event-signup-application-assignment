import type { Redis } from "ioredis";
import type { SeatUpdate, UpdatePublisher, UpdateSubscriber } from "../../usecase/ports.js";
import { assertUuid, channelKey } from "./keys.js";

const isCount = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;

function parseUpdate(raw: string): SeatUpdate | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null) return null;
  const d = data as Record<string, unknown>;
  try {
    if (typeof d.eventId !== "string") return null;
    assertUuid(d.eventId);
  } catch {
    return null;
  }
  if (!isCount(d.confirmed) || !isCount(d.seatsLeft) || !isCount(d.waitlistLength)) return null;
  return {
    eventId: d.eventId,
    confirmed: d.confirmed,
    seatsLeft: d.seatsLeft,
    waitlistLength: d.waitlistLength,
  };
}

export class RedisUpdatePublisher implements UpdatePublisher {
  constructor(private readonly redis: Redis) {}

  async publish(update: SeatUpdate): Promise<void> {
    await this.redis.publish(channelKey(update.eventId), JSON.stringify(update));
  }
}

export class RedisUpdateSubscriber implements UpdateSubscriber {
  constructor(private readonly connection: Redis) {}

  async subscribe(
    eventId: string,
    onMessage: (update: SeatUpdate) => void,
  ): Promise<() => Promise<void>> {
    const sub = this.connection.duplicate();
    const channel = channelKey(eventId);
    sub.on("error", () => {});
    sub.on("message", (_channel: string, raw: string) => {
      const update = parseUpdate(raw);
      if (update) onMessage(update);
    });
    try {
      await sub.subscribe(channel);
    } catch (err) {
      sub.disconnect();
      throw err;
    }
    return async () => {
      await sub.unsubscribe(channel);
      sub.disconnect();
    };
  }
}
