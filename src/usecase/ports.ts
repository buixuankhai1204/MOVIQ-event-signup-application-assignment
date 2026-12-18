import type { Attendee, ListedStatus } from "../domain/attendee.js";
import type { Event } from "../domain/event.js";
import type { SearchFilters } from "../domain/search.js";

export interface Clock {
  now(): Date;
}

export interface IdGenerator {
  next(): string;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export interface EventListItem {
  event: Event;
  confirmedCount: number;
}

export interface EventRepository {
  insert(event: Event): Promise<void>;
  findById(id: string): Promise<Event | null>;
  search(filters: SearchFilters, now: Date): Promise<Page<EventListItem>>;
  adjustWaitlistCount(eventId: string, delta: 1 | -1): Promise<void>;
}

export interface WaitlistedAttendee extends Attendee {
  position: number;
}

export interface AttendeeRepository {
  /**
   * Inserts the attendee; the database assigns seq. A duplicate (event_id, lower(email)),
   * cancelled rows included, must throw DuplicateEmailError.
   */
  insert(attendee: Attendee): Promise<void>;
  findByIdAndEmail(eventId: string, attendeeId: string, email: string): Promise<Attendee | null>;
  countConfirmed(eventId: string): Promise<number>;
  waitlistPosition(eventId: string, attendeeId: string): Promise<number>;
  listPage(
    eventId: string,
    status: ListedStatus,
    limit: number,
    cursor?: string,
  ): Promise<Page<Attendee & { position?: number }>>;
  markCancelled(attendeeId: string): Promise<void>;
  promoteEarliestWaitlisted(eventId: string): Promise<Attendee | null>;
}

export interface TxContext {
  events: EventRepository;
  attendees: AttendeeRepository;
}

export interface UnitOfWork {
  /**
   * Runs fn in one transaction and commits when it resolves, rolls back when it throws.
   * With lockEventId the event row is locked (SELECT ... FOR UPDATE) before fn runs.
   */
  run<T>(fn: (tx: TxContext) => Promise<T>, options?: { lockEventId?: string }): Promise<T>;
}

export interface SeatCounter {
  /**
   * Atomically takes a seat while taken < capacity. Returns the new value, -1 when full (counter
   * unchanged) or -2 when the counter key does not exist (rebuild it from Postgres, then retry).
   */
  tryTake(eventId: string, capacity: number): Promise<number>;
  /** DECR, used to give a seat back. A no-op when the key is missing or already 0. */
  release(eventId: string): Promise<void>;
  /** INCR. */
  restore(eventId: string): Promise<void>;
  /** DEL the counter key so the next take rebuilds it from Postgres. */
  drop(eventId: string): Promise<void>;
  exists(eventId: string): Promise<boolean>;
  /** SET key value NX. Returns true when the key was created. */
  initIfMissing(eventId: string, value: number): Promise<boolean>;
}

export interface ReadCache {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
}

export interface SeatUpdate {
  eventId: string;
  confirmed: number;
  seatsLeft: number;
  waitlistLength: number;
}

export interface UpdatePublisher {
  publish(update: SeatUpdate): Promise<void>;
}

export interface UpdateSubscriber {
  /** Subscribes to one event channel and returns an async unsubscribe. */
  subscribe(eventId: string, onMessage: (update: SeatUpdate) => void): Promise<() => Promise<void>>;
}

export const summaryCacheKey = (eventId: string): string => `evt:${eventId}:summary`;
