import { ValidationError } from "./errors.js";
import { parseDate } from "./event.js";

export const EVENT_STATES = ["upcoming", "past", "full"] as const;
export type EventState = (typeof EVENT_STATES)[number];

export const SEARCH_DEFAULT_LIMIT = 20;
export const SEARCH_MAX_LIMIT = 50;
export const ATTENDEE_DEFAULT_LIMIT = 50;
export const ATTENDEE_MAX_LIMIT = 100;

export interface SearchInput {
  q?: unknown;
  state?: unknown;
  from?: unknown;
  to?: unknown;
  limit?: unknown;
  cursor?: unknown;
}

export interface SearchFilters {
  q?: string;
  state?: EventState;
  from?: Date;
  to?: Date;
  limit: number;
  cursor?: string;
}

export interface PageInput {
  limit?: unknown;
  cursor?: unknown;
}

export function parseLimit(
  value: unknown,
  errors: Record<string, string>,
  defaultLimit: number,
  maxLimit: number,
): number {
  if (value === undefined || value === "") return defaultLimit;
  const n = typeof value === "string" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > maxLimit) {
    errors.limit = `limit must be a whole number from 1 to ${String(maxLimit)}`;
    return defaultLimit;
  }
  return n;
}

export function parseCursor(value: unknown, errors: Record<string, string>): string | undefined {
  if (value === undefined || value === "") return undefined;
  if (typeof value !== "string" || value.length > 300) {
    errors.cursor = "cursor is invalid";
    return undefined;
  }
  return value;
}

export function validatePage(input: PageInput): { limit: number; cursor?: string } {
  const errors: Record<string, string> = {};
  const limit = parseLimit(input.limit, errors, ATTENDEE_DEFAULT_LIMIT, ATTENDEE_MAX_LIMIT);
  const cursor = parseCursor(input.cursor, errors);
  if (Object.keys(errors).length > 0) throw new ValidationError(errors);
  return cursor === undefined ? { limit } : { limit, cursor };
}

export function validateSearch(input: SearchInput): SearchFilters {
  const errors: Record<string, string> = {};
  const filters: SearchFilters = { limit: parseLimit(input.limit, errors, SEARCH_DEFAULT_LIMIT, SEARCH_MAX_LIMIT) };

  if (input.q !== undefined && input.q !== "") {
    if (typeof input.q !== "string" || input.q.length > 100) errors.q = "q must be at most 100 characters";
    else filters.q = input.q.trim();
  }
  if (input.state !== undefined && input.state !== "") {
    if (!EVENT_STATES.includes(input.state as EventState)) errors.state = "state must be upcoming, past or full";
    else filters.state = input.state as EventState;
  }
  for (const key of ["from", "to"] as const) {
    const raw = input[key];
    if (raw === undefined || raw === "") continue;
    const date = parseDate(raw);
    if (!date) errors[key] = `${key} must be a valid date`;
    else filters[key] = date;
  }
  if (filters.from && filters.to && filters.from.getTime() > filters.to.getTime()) {
    errors.to = "to must not be before from";
  }
  const cursor = parseCursor(input.cursor, errors);
  if (cursor !== undefined) filters.cursor = cursor;

  if (Object.keys(errors).length > 0) throw new ValidationError(errors);
  return filters;
}
