import { parseListedStatus } from "../domain/attendee.js";
import { seatsLeft, type Event } from "../domain/event.js";
import { NotFoundError } from "../domain/errors.js";
import { ATTENDEE_DEFAULT_LIMIT, validatePage } from "../domain/search.js";
import {
  summaryCacheKey,
  type AttendeeRepository,
  type EventRepository,
  type Page,
  type ReadCache,
} from "./ports.js";
import type { Attendee } from "../domain/attendee.js";

export const CACHE_TIMEOUT_MS = 100;
export const SUMMARY_TTL_SECONDS = 15;
export const SUMMARY_TTL_JITTER_SECONDS = 5;
export const FIRST_PAGE_SIZE = ATTENDEE_DEFAULT_LIMIT;

export interface EventSummary {
  id: string;
  title: string;
  startsAt: string;
  capacity: number;
  confirmedCount: number;
  seatsLeft: number;
  waitlistLength: number;
}

export interface AttendeeView {
  id: string;
  name: string;
  status: Attendee["status"];
  position?: number;
}

export interface EventPage {
  event: EventSummary;
  confirmed: Page<AttendeeView>;
  waitlist: Page<AttendeeView>;
}

export interface GetEventDeps {
  events: EventRepository;
  attendees: AttendeeRepository;
  cache: ReadCache;
  random?: () => number;
  cacheTimeoutMs?: number;
}

export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("cache timeout"));
    }, ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error("cache failure"));
      },
    );
  });
}

export function toAttendeeView(a: Attendee & { position?: number }): AttendeeView {
  const view: AttendeeView = { id: a.id, name: a.name, status: a.status };
  if (a.position !== undefined) view.position = a.position;
  return view;
}

export function summarize(event: Event, confirmedCount: number): EventSummary {
  return {
    id: event.id,
    title: event.title,
    startsAt: event.startsAt.toISOString(),
    capacity: event.capacity,
    confirmedCount,
    seatsLeft: seatsLeft(event.capacity, confirmedCount),
    waitlistLength: event.waitlistCount,
  };
}

export function getEventUseCase(deps: GetEventDeps) {
  const random = deps.random ?? Math.random;
  const timeoutMs = deps.cacheTimeoutMs ?? CACHE_TIMEOUT_MS;

  async function loadSummary(eventId: string): Promise<EventSummary> {
    const key = summaryCacheKey(eventId);
    try {
      const cached = await withTimeout(deps.cache.get(key), timeoutMs);
      if (cached) return JSON.parse(cached) as EventSummary;
    } catch {
      // cache is an optimisation, fall through to Postgres
    }
    const event = await deps.events.findById(eventId);
    if (!event) throw new NotFoundError("event");
    const summary = summarize(event, await deps.attendees.countConfirmed(eventId));
    const ttl = SUMMARY_TTL_SECONDS + Math.floor(random() * SUMMARY_TTL_JITTER_SECONDS);
    try {
      await withTimeout(deps.cache.set(key, JSON.stringify(summary), ttl), timeoutMs);
    } catch {
      // ignored on purpose
    }
    return summary;
  }

  return async function getEvent(eventId: string): Promise<EventPage> {
    const event = await loadSummary(eventId);
    const [confirmed, waitlist] = await Promise.all([
      deps.attendees.listPage(eventId, "confirmed", FIRST_PAGE_SIZE),
      deps.attendees.listPage(eventId, "waitlisted", FIRST_PAGE_SIZE),
    ]);
    return {
      event,
      confirmed: { items: confirmed.items.map(toAttendeeView), nextCursor: confirmed.nextCursor },
      waitlist: { items: waitlist.items.map(toAttendeeView), nextCursor: waitlist.nextCursor },
    };
  };
}

export function listAttendeesUseCase(deps: Pick<GetEventDeps, "events" | "attendees">) {
  return async function listAttendees(
    eventId: string,
    input: { status?: unknown; limit?: unknown; cursor?: unknown },
  ): Promise<Page<AttendeeView>> {
    const status = parseListedStatus(input.status);
    const { limit, cursor } = validatePage(input);
    if (!(await deps.events.findById(eventId))) throw new NotFoundError("event");
    const page = await deps.attendees.listPage(eventId, status, limit, cursor);
    return { items: page.items.map(toAttendeeView), nextCursor: page.nextCursor };
  };
}
