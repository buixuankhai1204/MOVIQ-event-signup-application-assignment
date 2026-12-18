import type { Redis } from "ioredis";
import type { SeatCounter } from "../../usecase/ports.js";
import { seatKey } from "./keys.js";

const TAKE_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then
  return -2
end
if tonumber(raw) < tonumber(ARGV[1]) then
  return redis.call('INCR', KEYS[1])
end
return -1
`;

const RELEASE_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if raw and tonumber(raw) > 0 then
  return redis.call('DECR', KEYS[1])
end
return 0
`;

export class RedisSeatCounter implements SeatCounter {
  constructor(private readonly redis: Redis) {}

  async tryTake(eventId: string, capacity: number): Promise<number> {
    const result = await this.redis.eval(TAKE_SCRIPT, 1, seatKey(eventId), String(capacity));
    return Number(result);
  }

  async release(eventId: string): Promise<void> {
    await this.redis.eval(RELEASE_SCRIPT, 1, seatKey(eventId));
  }

  async restore(eventId: string): Promise<void> {
    await this.redis.incr(seatKey(eventId));
  }

  async drop(eventId: string): Promise<void> {
    await this.redis.del(seatKey(eventId));
  }

  async exists(eventId: string): Promise<boolean> {
    return (await this.redis.exists(seatKey(eventId))) === 1;
  }

  async initIfMissing(eventId: string, value: number): Promise<boolean> {
    return (await this.redis.set(seatKey(eventId), String(value), "NX")) === "OK";
  }
}
