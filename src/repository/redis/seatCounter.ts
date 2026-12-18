import type { Redis } from "ioredis";
import type { SeatCounter } from "../../usecase/ports.js";
import { seatKey } from "./keys.js";

const TAKE_SCRIPT = `
local v = tonumber(redis.call('GET', KEYS[1]) or '0')
if v < tonumber(ARGV[1]) then
  return redis.call('INCR', KEYS[1])
end
return -1
`;

export class RedisSeatCounter implements SeatCounter {
  constructor(private readonly redis: Redis) {}

  async tryTake(eventId: string, capacity: number): Promise<number> {
    const result = await this.redis.eval(TAKE_SCRIPT, 1, seatKey(eventId), String(capacity));
    return Number(result);
  }

  async release(eventId: string): Promise<void> {
    await this.redis.decr(seatKey(eventId));
  }

  async restore(eventId: string): Promise<void> {
    await this.redis.incr(seatKey(eventId));
  }

  async exists(eventId: string): Promise<boolean> {
    return (await this.redis.exists(seatKey(eventId))) === 1;
  }

  async initIfMissing(eventId: string, value: number): Promise<boolean> {
    return (await this.redis.set(seatKey(eventId), String(value), "NX")) === "OK";
  }
}
