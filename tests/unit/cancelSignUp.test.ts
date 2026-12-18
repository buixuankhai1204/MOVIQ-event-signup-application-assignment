import { describe, expect, it } from "vitest";
import type { Attendee } from "../../src/domain/attendee.js";
import { NotFoundError, UnavailableError } from "../../src/domain/errors.js";
import type { AttendeeRepository, EventRepository, SeatUpdate, UnitOfWork } from "../../src/usecase/ports.js";
import { cancelSignUpUseCase } from "../../src/usecase/cancelSignUp.js";

const person = (id: string, status: Attendee["status"], seq: number): Attendee => ({
  id,
  eventId: "e1",
  name: id,
  email: `${id}@x.io`,
  status,
  seq,
  createdAt: new Date("2026-12-18T10:00:00Z"),
});

function setup(rows: Attendee[], taken: number, waitlistCount: number) {
  const state = {
    rows,
    taken,
    event: {
      id: "e1",
      title: "Concert",
      startsAt: new Date("2027-01-01T10:00:00Z"),
      capacity: 1,
      waitlistCount,
      createdAt: new Date(),
    },
    redisDown: false,
    released: 0,
    locks: [] as (string | undefined)[],
    published: [] as SeatUpdate[],
  };
  const attendees = {
    findByIdAndEmail: (_e: string, id: string, email: string) => {
      const row = state.rows.find((r) => r.id === id && r.email === email.toLowerCase());
      return Promise.resolve(row ? { ...row } : null);
    },
    markCancelled: (id: string) => {
      const row = state.rows.find((r) => r.id === id);
      if (row) row.status = "cancelled";
      return Promise.resolve();
    },
    promoteEarliestWaitlisted: () => {
      const next = state.rows.filter((r) => r.status === "waitlisted").sort((a, b) => a.seq - b.seq)[0];
      if (next) next.status = "confirmed";
      return Promise.resolve(next ?? null);
    },
    countConfirmed: () => Promise.resolve(state.rows.filter((r) => r.status === "confirmed").length),
  } as unknown as AttendeeRepository;
  const events = {
    findById: () => Promise.resolve(state.event),
    adjustWaitlistCount: (_id: string, delta: number) => {
      state.event.waitlistCount += delta;
      return Promise.resolve();
    },
  } as unknown as EventRepository;
  const uow: UnitOfWork = {
    run: async (fn, options) => {
      state.locks.push(options?.lockEventId);
      const rows = state.rows.map((r) => ({ ...r }));
      try {
        return await fn({ events, attendees });
      } catch (error) {
        state.rows = rows;
        throw error;
      }
    },
  };
  const cancel = cancelSignUpUseCase({
    uow,
    events,
    attendees,
    counter: {
      tryTake: () => Promise.resolve(-1),
      release: () => {
        if (state.redisDown) return Promise.reject(new Error("redis down"));
        state.released += 1;
        state.taken -= 1;
        return Promise.resolve();
      },
      restore: () => Promise.resolve(),
      drop: () => Promise.resolve(),
      exists: () => (state.redisDown ? Promise.reject(new Error("redis down")) : Promise.resolve(true)),
      initIfMissing: () => Promise.resolve(true),
    },
    cache: { get: () => Promise.resolve(null), set: () => Promise.resolve(), del: () => Promise.resolve() },
    publisher: {
      publish: (u) => {
        state.published.push(u);
        return Promise.resolve();
      },
    },
  });
  return { state, cancel };
}

describe("cancelSignUp", () => {
  it("promotes the earliest waitlisted person and leaves the counter unchanged", async () => {
    const { state, cancel } = setup(
      [person("a", "confirmed", 1), person("c", "waitlisted", 3), person("b", "waitlisted", 2)],
      1,
      2,
    );

    expect(await cancel("e1", "a", "a@x.io")).toEqual({ promoted: "b" });

    expect(state.taken).toBe(1);
    expect(state.released).toBe(0);
    expect(state.event.waitlistCount).toBe(1);
    expect(state.locks).toEqual(["e1"]);
    expect(state.published).toEqual([{ eventId: "e1", confirmed: 1, seatsLeft: 0, waitlistLength: 1 }]);
  });

  it("decrements the counter when a confirmed attendee cancels and nobody waits", async () => {
    const { state, cancel } = setup([person("a", "confirmed", 1)], 1, 0);

    expect(await cancel("e1", "a", "A@x.io")).toEqual({ promoted: null });

    expect(state.released).toBe(1);
    expect(state.taken).toBe(0);
  });

  it("promotes no one when a waitlisted attendee cancels", async () => {
    const { state, cancel } = setup([person("a", "confirmed", 1), person("b", "waitlisted", 2)], 1, 1);

    expect(await cancel("e1", "b", "b@x.io")).toEqual({ promoted: null });

    expect(state.taken).toBe(1);
    expect(state.released).toBe(0);
    expect(state.event.waitlistCount).toBe(0);
    expect(state.rows.find((r) => r.id === "a")?.status).toBe("confirmed");
  });

  it("refuses a wrong email and changes nothing", async () => {
    const { state, cancel } = setup([person("a", "confirmed", 1)], 1, 0);

    await expect(cancel("e1", "a", "other@x.io")).rejects.toBeInstanceOf(NotFoundError);

    expect(state.rows[0]?.status).toBe("confirmed");
    expect(state.taken).toBe(1);
    expect(state.published).toHaveLength(0);
  });

  it("fails with unavailable and writes nothing when Redis is down", async () => {
    const { state, cancel } = setup([person("a", "confirmed", 1)], 1, 0);
    state.redisDown = true;

    await expect(cancel("e1", "a", "a@x.io")).rejects.toBeInstanceOf(UnavailableError);

    expect(state.rows[0]?.status).toBe("confirmed");
  });
});
