import { NotFoundError } from "../domain/errors.js";
import type { EventRepository, SeatUpdate, UpdateSubscriber } from "./ports.js";

export interface StreamUpdatesDeps {
  events: EventRepository;
  subscriber: UpdateSubscriber;
}

interface Channel {
  listeners: Set<(update: SeatUpdate) => void>;
  unsubscribe: Promise<() => Promise<void>>;
}

export function streamUpdatesUseCase(deps: StreamUpdatesDeps) {
  const channels = new Map<string, Channel>();

  return async function streamUpdates(
    eventId: string,
    onMessage: (update: SeatUpdate) => void,
  ): Promise<() => Promise<void>> {
    if (!(await deps.events.findById(eventId))) throw new NotFoundError("event");

    let channel = channels.get(eventId);
    if (!channel) {
      const listeners = new Set<(update: SeatUpdate) => void>();
      const created: Channel = {
        listeners,
        unsubscribe: deps.subscriber.subscribe(eventId, (update) => {
          const counts: SeatUpdate = {
            eventId: update.eventId,
            confirmed: update.confirmed,
            seatsLeft: update.seatsLeft,
            waitlistLength: update.waitlistLength,
          };
          for (const listener of listeners) listener(counts);
        }),
      };
      created.unsubscribe.catch(() => {
        if (channels.get(eventId) === created) channels.delete(eventId);
      });
      channels.set(eventId, created);
      channel = created;
    }

    const current = channel;
    current.listeners.add(onMessage);
    let closed = false;
    return async () => {
      if (closed) return;
      closed = true;
      current.listeners.delete(onMessage);
      if (current.listeners.size === 0 && channels.get(eventId) === current) {
        channels.delete(eventId);
        try {
          await (await current.unsubscribe)();
        } catch {
          // subscription never opened, nothing to close
        }
      }
    };
  };
}
