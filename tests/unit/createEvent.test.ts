import { describe, expect, it } from "vitest";
import { ValidationError } from "../../src/domain/errors.js";
import type { Event } from "../../src/domain/event.js";
import { createEventUseCase } from "../../src/usecase/createEvent.js";
import type { SeatCounter, TxContext, UnitOfWork } from "../../src/usecase/ports.js";

const now = new Date("2026-12-18T10:00:00Z");
const future = "2027-01-01T10:00:00Z";

function setup() {
  const inserted: Event[] = [];
  const counters: Array<[string, number]> = [];
  const uow: UnitOfWork = {
    run: (fn) =>
      fn({
        events: {
          insert: (e: Event) => {
            inserted.push(e);
            return Promise.resolve();
          },
        },
      } as unknown as TxContext),
  };
  const counter = {
    initIfMissing: (id: string, v: number) => {
      counters.push([id, v]);
      return Promise.resolve(true);
    },
  } as unknown as SeatCounter;
  const create = createEventUseCase({ uow, counter, clock: { now: () => now }, ids: { next: () => "evt-1" } });
  return { create, inserted, counters };
}

describe("createEvent", () => {
  it.each([
    { name: "capacity 1", capacity: 1, startsAt: future, ok: true },
    { name: "capacity 100,000", capacity: 100_000, startsAt: future, ok: true },
    { name: "capacity 0", capacity: 0, startsAt: future, ok: false },
    { name: "capacity 100,001", capacity: 100_001, startsAt: future, ok: false },
    { name: "a past date", capacity: 10, startsAt: "2026-12-01T10:00:00Z", ok: false },
  ])("accepts or rejects $name and writes nothing when invalid", async ({ capacity, startsAt, ok }) => {
    const { create, inserted, counters } = setup();
    const result = create({ title: "Fan meeting", startsAt, capacity });
    if (ok) {
      await expect(result).resolves.toMatchObject({ id: "evt-1", capacity });
      expect(inserted).toHaveLength(1);
      expect(counters).toEqual([["evt-1", 0]]);
    } else {
      await expect(result).rejects.toBeInstanceOf(ValidationError);
      expect(inserted).toHaveLength(0);
      expect(counters).toHaveLength(0);
    }
  });
});
