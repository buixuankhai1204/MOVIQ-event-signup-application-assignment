import type { Redis } from "ioredis";
import type { SeatUpdate, UpdatePublisher, UpdateSubscriber } from "../../usecase/ports.js";
import { channelKey } from "./keys.js";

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
    sub.on("message", (_channel: string, raw: string) => {
      try {
        onMessage(JSON.parse(raw) as SeatUpdate);
      } catch {
        return;
      }
    });
    await sub.subscribe(channel);
    return async () => {
      await sub.unsubscribe(channel);
      sub.disconnect();
    };
  }
}
