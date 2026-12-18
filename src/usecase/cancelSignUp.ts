import { NotFoundError } from "../domain/errors.js";
import {
  afterCommit,
  buildUpdate,
  reportError,
  viaRedis,
  type SeatDeps,
} from "./signUp.js";

export function cancelSignUpUseCase(deps: SeatDeps) {
  return async function cancelSignUp(
    eventId: string,
    attendeeId: string,
    email: string,
  ): Promise<{ promoted: string | null }> {
    const normalized = email.trim().toLowerCase();
    const found = await deps.attendees.findByIdAndEmail(eventId, attendeeId, normalized);
    if (!found || found.status === "cancelled") throw new NotFoundError("signup");

    const state = { released: false };
    try {
      const { promoted, update } = await deps.uow.run(
        async (tx) => {
          const current = await tx.attendees.findByIdAndEmail(eventId, attendeeId, normalized);
          if (!current || current.status === "cancelled") throw new NotFoundError("signup");
          const event = await tx.events.findById(eventId);
          if (!event) throw new NotFoundError("event");
          let waitlistLength = event.waitlistCount;
          let promotedId: string | null = null;

          await tx.attendees.markCancelled(attendeeId);
          if (current.status === "confirmed") {
            const next = await tx.attendees.promoteEarliestWaitlisted(eventId);
            if (next) {
              await tx.events.adjustWaitlistCount(eventId, -1);
              waitlistLength -= 1;
              promotedId = next.id;
            } else {
              await viaRedis(() => deps.counter.release(eventId));
              state.released = true;
            }
          } else {
            await tx.events.adjustWaitlistCount(eventId, -1);
            waitlistLength -= 1;
          }
          const confirmed = await tx.attendees.countConfirmed(eventId);
          return { promoted: promotedId, update: buildUpdate(eventId, event.capacity, confirmed, waitlistLength) };
        },
        { lockEventId: eventId },
      );
      await afterCommit(deps, update);
      return { promoted };
    } catch (error) {
      if (state.released) {
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            await deps.counter.drop(eventId);
            break;
          } catch (dropError) {
            reportError(deps, dropError);
          }
        }
      }
      throw error;
    }
  };
}
