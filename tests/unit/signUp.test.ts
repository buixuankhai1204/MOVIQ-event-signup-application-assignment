import { describe, expect, it } from "vitest";
import type { Attendee } from "../../src/domain/attendee.js";
import { DuplicateEmailError, UnavailableError } from "../../src/domain/errors.js";
import type { Event } from "../../src/domain/event.js";
import type {
  AttendeeRepository,
  EventRepository,
  SeatCounter,
  SeatUpdate,
  TxContext,
  UnitOfWork,
} from "../../src/usecase/ports.js";
import { signUpUseCase } from "../../src/usecase/signUp.js";

class World {
  event: Event = {
    id: "e1",
    title: "Concert",
    startsAt: new Date("2027-01-01T10:00:00Z"),
    capacity: 1,
    waitlistCount: 0,
    createdAt: new Date("2026-12-18T10:00:00Z"),
  };
  rows: Attendee[] = [];
  taken = 0;
  seq = 0;
  redisDown = false;
  failInsertWith: Error | null = null;
  failAtCommit = false;
  calls: string[] = [];
  locks: (string | undefined)[] = [];
  published: SeatUpdate[] = [];
  deleted: string[] = [];

  counter: SeatCounter = {
    tryTake: (_id, capacity) => {
      if (this.redisDown) return Promise.reject(new Error("redis down"));
      if (this.taken >= capacity) return Promise.resolve(-1);
      this.taken += 1;
      return Promise.resolve(this.taken);
    },
    release: () => {
      this.calls.push("release");
      this.taken -= 1;
      return Promise.resolve();
    },
    restore: () => Promise.resolve(),
    drop: () => {
      this.calls.push("drop");
      return Promise.resolve();
    },
    exists: () => (this.redisDown ? Promise.reject(new Error("redis down")) : Promise.resolve(true)),
    initIfMissing: () => Promise.resolve(true),
  };

  repos(): TxContext {
    const attendees = {
      insert: (a: Attendee) => {
        if (this.failInsertWith) return Promise.reject(this.failInsertWith);
        if (this.rows.some((r) => r.email.toLowerCase() === a.email.toLowerCase())) {
          return Promise.reject(new DuplicateEmailError());
        }
        this.seq += 1;
        this.rows.push({ ...a, seq: this.seq });
        return Promise.resolve();
      },
      promoteEarliestWaitlisted: () => {
        const next = this.rows.filter((r) => r.status === "waitlisted").sort((a, b) => a.seq - b.seq)[0];
        if (next) next.status = "confirmed";
        return Promise.resolve(next ?? null);
      },
      countConfirmed: () => Promise.resolve(this.rows.filter((r) => r.status === "confirmed").length),
      waitlistPosition: (_e: string, id: string) => {
        const me = this.rows.find((r) => r.id === id);
        return Promise.resolve(this.rows.filter((r) => r.status === "waitlisted" && r.seq < (me?.seq ?? 0)).length + 1);
      },
    } as unknown as AttendeeRepository;
    const events = {
      findById: () => Promise.resolve({ ...this.event }),
      adjustWaitlistCount: (_id: string, delta: number) => {
        this.event.waitlistCount += delta;
        return Promise.resolve();
      },
    } as unknown as EventRepository;
    return { events, attendees };
  }

  uow: UnitOfWork = {
    run: async (fn, options) => {
      this.locks.push(options?.lockEventId);
      const rows = this.rows.map((r) => ({ ...r }));
      const waitlistCount = this.event.waitlistCount;
      try {
        const out = await fn(this.repos());
        if (this.failAtCommit) throw new Error("commit connection lost");
        return out;
      } catch (error) {
        this.rows = rows;
        this.event.waitlistCount = waitlistCount;
        throw error;
      }
    },
  };

  useCase() {
    let n = 0;
    const tx = this.repos();
    return signUpUseCase({
      uow: this.uow,
      counter: this.counter,
      events: tx.events,
      attendees: tx.attendees,
      cache: {
        get: () => Promise.resolve(null),
        set: () => Promise.resolve(),
        del: (key) => {
          this.deleted.push(key);
          return Promise.resolve();
        },
      },
      publisher: {
        publish: (u) => {
          this.published.push(u);
          return Promise.resolve();
        },
      },
      clock: { now: () => new Date("2026-12-18T12:00:00Z") },
      ids: { next: () => `a${String((n += 1))}` },
    });
  }
}

const who = (n: string) => ({ name: `Person ${n}`, email: `${n}@x.io` });

describe("signUp", () => {
  it("confirms the last seat, then waitlists the next people at positions 1 and 2", async () => {
    const world = new World();
    const signUp = world.useCase();

    expect(await signUp("e1", who("a"))).toMatchObject({ status: "confirmed" });
    expect(await signUp("e1", who("b"))).toMatchObject({ status: "waitlisted", position: 1 });
    expect(await signUp("e1", who("c"))).toMatchObject({ status: "waitlisted", position: 2 });

    expect(world.taken).toBe(1);
    expect(world.event.waitlistCount).toBe(2);
    expect(world.locks).toEqual([undefined, "e1", "e1"]);
  });

  it("gives the seat back when the insert fails after the seat was taken", async () => {
    const world = new World();
    world.failInsertWith = new Error("connection lost");

    await expect(world.useCase()("e1", who("a"))).rejects.toThrow("connection lost");

    expect(world.calls).toEqual(["release"]);
    expect(world.taken).toBe(0);
    expect(world.published).toHaveLength(0);
  });

  it("refuses a cancelled person who signs up again and restores the counter", async () => {
    const world = new World();
    world.rows.push({ id: "old", eventId: "e1", name: "A", email: "a@x.io", status: "cancelled", seq: 1, createdAt: new Date() });

    await expect(world.useCase()("e1", { name: "A", email: "A@X.io" })).rejects.toBeInstanceOf(DuplicateEmailError);

    expect(world.taken).toBe(0);
    expect(world.rows).toHaveLength(1);
  });

  it("drops the counter key and neither promotes nor decrements when COMMIT throws after the write", async () => {
    const world = new World();
    world.rows.push({ id: "w", eventId: "e1", name: "W", email: "w@x.io", status: "waitlisted", seq: 1, createdAt: new Date() });
    world.seq = 1;
    world.event.waitlistCount = 1;
    world.failAtCommit = true;

    await expect(world.useCase()("e1", who("a"))).rejects.toThrow("commit connection lost");

    expect(world.calls).toEqual(["drop"]);
    expect(world.rows.find((r) => r.id === "w")?.status).toBe("waitlisted");
    expect(world.event.waitlistCount).toBe(1);
  });

  it("fails with unavailable and writes nothing when Redis is down", async () => {
    const world = new World();
    world.redisDown = true;

    await expect(world.useCase()("e1", who("a"))).rejects.toBeInstanceOf(UnavailableError);

    expect(world.rows).toHaveLength(0);
    expect(world.published).toHaveLength(0);
  });

  it("publishes ids and counts only, after the commit, and clears the summary key", async () => {
    const world = new World();
    await world.useCase()("e1", who("a"));

    expect(world.deleted).toEqual(["evt:e1:summary"]);
    expect(world.published).toEqual([{ eventId: "e1", confirmed: 1, seatsLeft: 0, waitlistLength: 0 }]);
    expect(JSON.stringify(world.published)).not.toContain("x.io");
  });
});
