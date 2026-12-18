import { ValidationError } from "./errors.js";

export const MIN_CAPACITY = 1;
export const MAX_CAPACITY = 100_000;
export const MAX_TITLE_LENGTH = 150;

export interface Event {
  id: string;
  title: string;
  startsAt: Date;
  capacity: number;
  waitlistCount: number;
  createdAt: Date;
}

export interface NewEventInput {
  title: unknown;
  startsAt: unknown;
  capacity: unknown;
}

export interface ValidNewEvent {
  title: string;
  startsAt: Date;
  capacity: number;
}

export function seatsLeft(capacity: number, confirmed: number): number {
  return Math.max(0, capacity - confirmed);
}

export function validateNewEvent(input: NewEventInput, now: Date): ValidNewEvent {
  const errors: Record<string, string> = {};

  const title = typeof input.title === "string" ? input.title.trim() : "";
  if (title.length === 0 || title.length > MAX_TITLE_LENGTH) {
    errors.title = `title must be 1 to ${String(MAX_TITLE_LENGTH)} characters`;
  }

  const startsAt = parseDate(input.startsAt);
  if (!startsAt) {
    errors.startsAt = "startsAt must be a valid date and time";
  } else if (startsAt.getTime() <= now.getTime()) {
    errors.startsAt = "startsAt must be in the future";
  }

  const capacity = input.capacity;
  if (
    typeof capacity !== "number" ||
    !Number.isInteger(capacity) ||
    capacity < MIN_CAPACITY ||
    capacity > MAX_CAPACITY
  ) {
    errors.capacity = `capacity must be a whole number from ${String(MIN_CAPACITY)} to ${String(MAX_CAPACITY)}`;
  }

  if (Object.keys(errors).length > 0) throw new ValidationError(errors);
  return { title, startsAt: startsAt as Date, capacity: capacity as number };
}

const HAS_OFFSET = /(Z|[+-]\d{2}:?\d{2})$/i;

export function parseDate(value: unknown): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value !== "string" || !HAS_OFFSET.test(value)) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}
