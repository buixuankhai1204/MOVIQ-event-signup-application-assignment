import type { Redis } from "ioredis";
import type { ReadCache } from "../../usecase/ports.js";

const TIMEOUT_MS = 100;
const JITTER_SECONDS = 10;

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
      return await withTimeout(this.redis.get(key));
    } catch (err) {
      this.onError(err);
      return null;
    }
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    const ttl = ttlSeconds + Math.floor(Math.random() * (JITTER_SECONDS + 1));
    try {
      await withTimeout(this.redis.set(key, value, "EX", ttl));
    } catch (err) {
      this.onError(err);
    }
  }

  async del(key: string): Promise<void> {
    try {
      await withTimeout(this.redis.del(key));
    } catch (err) {
      this.onError(err);
    }
  }
}
