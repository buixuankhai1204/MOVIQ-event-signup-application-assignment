import { validateNewEvent, type Event, type NewEventInput } from "../domain/event.js";
import type { Clock, EventRepository, IdGenerator, SeatCounter, UnitOfWork } from "./ports.js";

export interface CreateEventDeps {
  uow: UnitOfWork;
  counter: SeatCounter;
  clock: Clock;
  ids: IdGenerator;
  onCounterError?: (error: unknown) => void;
}

export function createEventUseCase(deps: CreateEventDeps) {
  return async function createEvent(input: NewEventInput): Promise<Event> {
    const now = deps.clock.now();
    const valid = validateNewEvent(input, now);
    const event: Event = {
      id: deps.ids.next(),
      title: valid.title,
      startsAt: valid.startsAt,
      capacity: valid.capacity,
      waitlistCount: 0,
      createdAt: now,
    };
    await deps.uow.run(({ events }: { events: EventRepository }) => events.insert(event));
    try {
      await deps.counter.initIfMissing(event.id, 0);
    } catch (error) {
      deps.onCounterError?.(error);
    }
    return event;
  };
}
