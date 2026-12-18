import type { Redis } from "ioredis";
import type { ReadCache } from "../../usecase/ports.js";

const TIMEOUT_MS = 100;
const KEY_PATTERN =
  /^(evt:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:summary|events:search:[0-9a-f]{16,64})$/i;

function assertKey(key: string): string {
  if (!KEY_PATTERN.test(key)) throw new Error("invalid cache key");
  return key;
}

function withTimeout<T>(promise: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { reject(new Error("redis timeout")); }, TIMEOUT_MS);
  });
  return Promise.race([promise, timeout]).finally(() => { clearTimeout(timer); });
}

export class RedisReadCache implements ReadCache {
  constructor(
    private readonly redis: Redis,
    private readonly onError: (err: unknown) => void = () => {},
  ) {}

  async get(key: string): Promise<string | null> {
    try {
      return await withTimeout(this.redis.get(assertKey(key)));
    } catch (err) {
      this.onError(err);
      return null;
    }
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    const ttl = ttlSeconds + Math.floor(Math.random() * (ttlSeconds * 0.1 + 1));
    try {
      await withTimeout(this.redis.set(assertKey(key), value, "EX", ttl));
    } catch (err) {
      this.onError(err);
    }
  }

  async del(key: string): Promise<void> {
    try {
      await withTimeout(this.redis.del(assertKey(key)));
    } catch (err) {
      this.onError(err);
    }
  }
}
