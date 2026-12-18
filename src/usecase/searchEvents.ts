import { createHash } from "node:crypto";
import { validateSearch, type SearchInput } from "../domain/search.js";
import { CACHE_TIMEOUT_MS, summarize, withTimeout, type EventSummary } from "./getEvent.js";
import type { Clock, EventRepository, Page, ReadCache } from "./ports.js";

export const SEARCH_TTL_SECONDS = 30;
export const SEARCH_TTL_JITTER_SECONDS = 10;

export interface SearchEventsDeps {
  events: EventRepository;
  cache: ReadCache;
  clock: Clock;
  random?: () => number;
  cacheTimeoutMs?: number;
}

export function searchEventsUseCase(deps: SearchEventsDeps) {
  const random = deps.random ?? Math.random;
  const timeoutMs = deps.cacheTimeoutMs ?? CACHE_TIMEOUT_MS;

  return async function searchEvents(input: SearchInput): Promise<Page<EventSummary>> {
    const filters = validateSearch(input);
    const digest = createHash("sha256")
      .update(
        JSON.stringify([
          filters.q?.toLowerCase() ?? null,
          filters.state ?? null,
          filters.from?.toISOString() ?? null,
          filters.to?.toISOString() ?? null,
          filters.cursor ?? null,
          filters.limit,
        ]),
      )
      .digest("hex");
    const key = `events:search:${digest}`;

    try {
      const cached = await withTimeout(deps.cache.get(key), timeoutMs);
      if (cached) return JSON.parse(cached) as Page<EventSummary>;
    } catch {
      // cache is an optimisation, fall through to Postgres
    }

    const page = await deps.events.search(filters, deps.clock.now());
    const result: Page<EventSummary> = {
      items: page.items.map((item) => summarize(item.event, item.confirmedCount)),
      nextCursor: page.nextCursor,
    };
    const ttl = SEARCH_TTL_SECONDS + Math.floor(random() * SEARCH_TTL_JITTER_SECONDS);
    try {
      await withTimeout(deps.cache.set(key, JSON.stringify(result), ttl), timeoutMs);
    } catch {
      // ignored on purpose
    }
    return result;
  };
}
