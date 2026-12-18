import { ValidationError } from "./errors.js";

export const ATTENDEE_STATUSES = ["confirmed", "waitlisted", "cancelled"] as const;
export type AttendeeStatus = (typeof ATTENDEE_STATUSES)[number];
export type ListedStatus = "confirmed" | "waitlisted";

export interface Attendee {
  id: string;
  eventId: string;
  name: string;
  email: string;
  status: AttendeeStatus;
  seq: number;
  createdAt: Date;
}

export interface ValidSignUp {
  name: string;
  email: string;
}

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateSignUp(input: { name: unknown; email: unknown }): ValidSignUp {
  const errors: Record<string, string> = {};
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
  if (name.length === 0 || name.length > 100) errors.name = "name must be 1 to 100 characters";
  if (email.length > 254 || !EMAIL_SHAPE.test(email)) errors.email = "email must be a valid address";
  if (Object.keys(errors).length > 0) throw new ValidationError(errors);
  return { name, email };
}

export function waitlistPosition(waitlistedAhead: number): number {
  return waitlistedAhead + 1;
}

export function parseListedStatus(value: unknown): ListedStatus {
  if (value === "confirmed" || value === "waitlisted") return value;
  throw new ValidationError({ status: "status must be confirmed or waitlisted" });
}
