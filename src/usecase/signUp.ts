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

export async function ensureCounter(deps: SeatDeps, eventId: string): Promise<void> {
  if (await viaRedis(() => deps.counter.exists(eventId))) return;
  await deps.uow.run(
    async ({ attendees }) => {
      const confirmed = await attendees.countConfirmed(eventId);
      await viaRedis(() => deps.counter.initIfMissing(eventId, confirmed));
    },
    { lockEventId: eventId },
  );
}

export function buildUpdate(eventId: string, capacity: number, confirmed: number, waitlistLength: number): SeatUpdate {
  return { eventId, confirmed, seatsLeft: seatsLeft(capacity, confirmed), waitlistLength };
}

export async function afterCommit(deps: SeatDeps, update: SeatUpdate): Promise<void> {
  try {
    await deps.cache.del(summaryCacheKey(update.eventId));
  } catch (error) {
    deps.onSideEffectError?.(error);
  }
  try {
    await deps.publisher.publish(update);
  } catch (error) {
    deps.onSideEffectError?.(error);
  }
}

export function signUpUseCase(deps: SignUpDeps) {
  const giveBack = async (eventId: string): Promise<void> => {
    try {
      await deps.counter.release(eventId);
    } catch (error) {
      deps.onSideEffectError?.(error);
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

  return async function signUp(eventId: string, input: { name: unknown; email: unknown }): Promise<SignUpResult> {
    const { name, email } = validateSignUp(input);
    const event = await deps.events.findById(eventId);
    if (!event) throw new NotFoundError("event");
    await ensureCounter(deps, eventId);

    const seat = await viaRedis(() => deps.counter.tryTake(eventId, event.capacity));
    if (seat > 0) {
      const attendee = build(eventId, name, email, "confirmed");
      try {
        await deps.uow.run(({ attendees }) => attendees.insert(attendee));
      } catch (error) {
        await giveBack(eventId);
        throw error;
      }
      try {
        const [confirmed, fresh] = await Promise.all([
          deps.attendees.countConfirmed(eventId),
          deps.events.findById(eventId),
        ]);
        await afterCommit(deps, buildUpdate(eventId, event.capacity, confirmed, fresh?.waitlistCount ?? 0));
      } catch (error) {
        deps.onSideEffectError?.(error);
      }
      return { attendeeId: attendee.id, status: "confirmed" };
    }

    const state = { seatTaken: false };
    try {
      const { result, update } = await deps.uow.run(
        async (tx) => {
          const locked = await tx.events.findById(eventId);
          if (!locked) throw new NotFoundError("event");
          const retry = await viaRedis(() => deps.counter.tryTake(eventId, locked.capacity));
          state.seatTaken = retry > 0;
          if (state.seatTaken) {
            const attendee = build(eventId, name, email, "confirmed");
            await tx.attendees.insert(attendee);
            const confirmed = await tx.attendees.countConfirmed(eventId);
            return {
              result: { attendeeId: attendee.id, status: "confirmed" } as SignUpResult,
              update: buildUpdate(eventId, locked.capacity, confirmed, locked.waitlistCount),
            };
          }
          const attendee = build(eventId, name, email, "waitlisted");
          await tx.attendees.insert(attendee);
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
      if (state.seatTaken) await giveBack(eventId);
      throw error;
    }
  };
}
