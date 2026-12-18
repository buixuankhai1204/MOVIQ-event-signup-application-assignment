import { validateSignUp, type Attendee } from "../domain/attendee.js";
import { NotFoundError, UnavailableError } from "../domain/errors.js";
import { seatsLeft } from "../domain/event.js";
import {
  summaryCacheKey,
  type AttendeeRepository,
  type EventRepository,
  type IdGenerator,
  type Clock,
  type ReadCache,
  type SeatCounter,
  type SeatUpdate,
  type TxContext,
  type UnitOfWork,
  type UpdatePublisher,
} from "./ports.js";

export interface SeatDeps {
  uow: UnitOfWork;
  counter: SeatCounter;
  events: EventRepository;
  attendees: AttendeeRepository;
  cache: ReadCache;
  publisher: UpdatePublisher;
  onSideEffectError?: (error: unknown) => void;
}

export interface SignUpDeps extends SeatDeps {
  clock: Clock;
  ids: IdGenerator;
}

export type SignUpResult =
  | { attendeeId: string; status: "confirmed" }
  | { attendeeId: string; status: "waitlisted"; position: number };

export async function viaRedis<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch {
    throw new UnavailableError("Seat counter is unavailable");
  }
}

export function reportError(deps: SeatDeps, error: unknown): void {
  (deps.onSideEffectError ?? console.error)(error);
}

const MISSING = -2;

export async function takeSeat(
  deps: SeatDeps,
  eventId: string,
  capacity: number,
  rebuild: () => Promise<void>,
): Promise<number> {
  const first = await viaRedis(() => deps.counter.tryTake(eventId, capacity));
  if (first !== MISSING) return first;
  await rebuild();
  const second = await viaRedis(() => deps.counter.tryTake(eventId, capacity));
  if (second === MISSING) throw new UnavailableError("Seat counter is unavailable");
  return second;
}

export async function rebuildCounter(deps: SeatDeps, tx: TxContext, eventId: string): Promise<void> {
  const event = await tx.events.findById(eventId);
  if (!event) throw new NotFoundError("event");
  let confirmed = await tx.attendees.countConfirmed(eventId);
  while (confirmed < event.capacity) {
    const next = await tx.attendees.promoteEarliestWaitlisted(eventId);
    if (!next) break;
    await tx.events.adjustWaitlistCount(eventId, -1);
    confirmed += 1;
  }
  await viaRedis(() => deps.counter.initIfMissing(eventId, confirmed));
}

export function buildUpdate(eventId: string, capacity: number, confirmed: number, waitlistLength: number): SeatUpdate {
  return { eventId, confirmed, seatsLeft: seatsLeft(capacity, confirmed), waitlistLength };
}

export async function afterCommit(deps: SeatDeps, update: SeatUpdate): Promise<void> {
  try {
    await deps.cache.del(summaryCacheKey(update.eventId));
  } catch (error) {
    reportError(deps, error);
  }
  try {
    await deps.publisher.publish(update);
  } catch (error) {
    reportError(deps, error);
  }
}

export function signUpUseCase(deps: SignUpDeps) {
  const giveBack = async (eventId: string): Promise<void> => {
    try {
      const update = await deps.uow.run(
        async (tx) => {
          const event = await tx.events.findById(eventId);
          if (!event) throw new NotFoundError("event");
          const next = await tx.attendees.promoteEarliestWaitlisted(eventId);
          if (!next) {
            await deps.counter.release(eventId);
            return null;
          }
          await tx.events.adjustWaitlistCount(eventId, -1);
          const confirmed = await tx.attendees.countConfirmed(eventId);
          return buildUpdate(eventId, event.capacity, confirmed, event.waitlistCount - 1);
        },
        { lockEventId: eventId },
      );
      if (update) await afterCommit(deps, update);
    } catch (error) {
      reportError(deps, error);
      try {
        await deps.counter.drop(eventId);
      } catch (dropError) {
        reportError(deps, dropError);
      }
    }
  };

  const build = (eventId: string, name: string, email: string, status: Attendee["status"]): Attendee => ({
    id: deps.ids.next(),
    eventId,
    name,
    email,
    status,
    seq: 0,
    createdAt: deps.clock.now(),
  });

  const rebuildLocked = (eventId: string) => () =>
    deps.uow.run((tx) => rebuildCounter(deps, tx, eventId), { lockEventId: eventId });

  const dropCounter = async (eventId: string): Promise<void> => {
    try {
      await deps.counter.drop(eventId);
    } catch (error) {
      reportError(deps, error);
    }
  };

  return async function signUp(eventId: string, input: { name: unknown; email: unknown }): Promise<SignUpResult> {
    const { name, email } = validateSignUp(input);
    const event = await deps.events.findById(eventId);
    if (!event) throw new NotFoundError("event");

    const seat = await takeSeat(deps, eventId, event.capacity, rebuildLocked(eventId));
    if (seat > 0) {
      const attendee = build(eventId, name, email, "confirmed");
      const written = { inserted: false };
      try {
        await deps.uow.run(async ({ attendees }) => {
          await attendees.insert(attendee);
          written.inserted = true;
        });
      } catch (error) {
        if (written.inserted) await dropCounter(eventId);
        else await giveBack(eventId);
        throw error;
      }
      try {
        const [confirmed, fresh] = await Promise.all([
          deps.attendees.countConfirmed(eventId),
          deps.events.findById(eventId),
        ]);
        await afterCommit(deps, buildUpdate(eventId, event.capacity, confirmed, fresh?.waitlistCount ?? 0));
      } catch (error) {
        reportError(deps, error);
      }
      return { attendeeId: attendee.id, status: "confirmed" };
    }

    const state = { seatTaken: false, inserted: false };
    try {
      const { result, update } = await deps.uow.run(
        async (tx) => {
          const first = await tx.events.findById(eventId);
          if (!first) throw new NotFoundError("event");
          const retry = await takeSeat(deps, eventId, first.capacity, () => rebuildCounter(deps, tx, eventId));
          state.seatTaken = retry > 0;
          const locked = (await tx.events.findById(eventId)) ?? first;
          if (state.seatTaken) {
            const attendee = build(eventId, name, email, "confirmed");
            await tx.attendees.insert(attendee);
            state.inserted = true;
            const confirmed = await tx.attendees.countConfirmed(eventId);
            return {
              result: { attendeeId: attendee.id, status: "confirmed" } as SignUpResult,
              update: buildUpdate(eventId, locked.capacity, confirmed, locked.waitlistCount),
            };
          }
          const attendee = build(eventId, name, email, "waitlisted");
          await tx.attendees.insert(attendee);
          state.inserted = true;
          await tx.events.adjustWaitlistCount(eventId, 1);
          const position = await tx.attendees.waitlistPosition(eventId, attendee.id);
          const confirmed = await tx.attendees.countConfirmed(eventId);
          return {
            result: { attendeeId: attendee.id, status: "waitlisted", position } as SignUpResult,
            update: buildUpdate(eventId, locked.capacity, confirmed, locked.waitlistCount + 1),
          };
        },
        { lockEventId: eventId },
      );
      await afterCommit(deps, update);
      return result;
    } catch (error) {
      if (state.inserted) await dropCounter(eventId);
      else if (state.seatTaken) await giveBack(eventId);
      throw error;
    }
  };
}
