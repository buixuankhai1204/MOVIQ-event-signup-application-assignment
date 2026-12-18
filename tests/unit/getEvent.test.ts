import { describe, expect, it } from "vitest";
import type { Attendee } from "../../src/domain/attendee.js";
import type { Event } from "../../src/domain/event.js";
import { ValidationError } from "../../src/domain/errors.js";
import { searchEventsUseCase } from "../../src/usecase/searchEvents.js";
import { getEventUseCase } from "../../src/usecase/getEvent.js";
import type { AttendeeRepository, EventRepository, ReadCache } from "../../src/usecase/ports.js";

const event: Event = {
  id: "e1",
  title: "Concert",
  startsAt: new Date("2027-01-01T10:00:00Z"),
  capacity: 5,
  waitlistCount: 1,
  createdAt: new Date("2026-12-18T10:00:00Z"),
};
const person = (id: string, status: Attendee["status"]): Attendee => ({
  id,
  eventId: "e1",
  name: id,
  email: `${id}@x.io`,
  status,
  seq: 1,
  createdAt: event.createdAt,
});

describe("getEvent", () => {
  it("still answers from Postgres when the cache throws", async () => {
    const cache: ReadCache = {
      get: () => Promise.reject(new Error("redis down")),
      set: () => Promise.reject(new Error("redis down")),
      del: () => Promise.resolve(),
    };
    const events = { findById: () => Promise.resolve(event) } as unknown as EventRepository;
    const attendees = {
      countConfirmed: () => Promise.resolve(2),
      listPage: (_id: string, status: "confirmed" | "waitlisted") =>
        Promise.resolve({
          items:
            status === "confirmed"
              ? [person("a", "confirmed"), person("b", "confirmed")]
              : [{ ...person("c", "waitlisted"), position: 1 }],
          nextCursor: null,
        }),
    } as unknown as AttendeeRepository;

    const page = await getEventUseCase({ events, attendees, cache })("e1");

    expect(page.event).toMatchObject({ seatsLeft: 3, waitlistLength: 1 });
    expect(page.confirmed.items).toHaveLength(2);
    expect(page.waitlist.items[0]).toEqual({ id: "c", name: "c", status: "waitlisted", position: 1 });
    expect(JSON.stringify(page)).not.toContain("@");
  });
});

describe("searchEvents validation", () => {
  it.each([
    { name: "state upcoming", input: { state: "upcoming" }, ok: true },
    { name: "state past", input: { state: "past" }, ok: true },
    { name: "state full", input: { state: "full" }, ok: true },
    { name: "unknown state", input: { state: "soon" }, ok: false },
    { name: "from after to", input: { from: "2027-02-01T00:00:00Z", to: "2027-01-01T00:00:00Z" }, ok: false },
    { name: "date without offset", input: { from: "2027-01-01T10:00:00" }, ok: false },
    { name: "limit 50", input: { limit: "50" }, ok: true },
    { name: "limit 51", input: { limit: "51" }, ok: false },
    { name: "limit 0", input: { limit: "0" }, ok: false },
  ])("$name: only valid filters reach the repository", async ({ input, ok }) => {
    let calls = 0;
    const events = {
      search: () => {
        calls++;
        return Promise.resolve({ items: [], nextCursor: null });
      },
    } as unknown as EventRepository;
    const cache: ReadCache = {
      get: () => Promise.resolve(null),
      set: () => Promise.resolve(),
      del: () => Promise.resolve(),
    };
    const search = searchEventsUseCase({ events, cache, clock: { now: () => event.createdAt } });

    if (ok) await expect(search(input)).resolves.toEqual({ items: [], nextCursor: null });
    else await expect(search(input)).rejects.toBeInstanceOf(ValidationError);
    expect(calls).toBe(ok ? 1 : 0);
  });
});
