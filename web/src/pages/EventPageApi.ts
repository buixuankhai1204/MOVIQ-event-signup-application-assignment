import { API_BASE, ApiError } from "../api/client";

export interface EventSummaryView {
  id: string;
  title: string;
  startsAt: string;
  capacity: number;
  confirmedCount: number;
  seatsLeft: number;
  waitlistLength: number;
}

export interface AttendeeItem {
  id: string;
  name: string;
  position?: number;
}

export interface AttendeePage {
  items: AttendeeItem[];
  nextCursor: string | null;
}

export type SignUpResult =
  | { attendeeId: string; status: "confirmed" }
  | { attendeeId: string; status: "waitlisted"; position: number };

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, init);
  } catch {
    throw new ApiError(0, "The server could not be reached. Check your connection and try again.");
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      typeof body === "object" && body !== null && "error" in body && typeof body.error === "string"
        ? body.error
        : `Request failed with status ${String(response.status)}.`;
    throw new ApiError(response.status, message);
  }
  return body as T;
}

function postJson<T>(path: string, body: unknown): Promise<T> {
  return call<T>(path, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export async function fetchSummary(eventId: string): Promise<EventSummaryView> {
  const page = await call<{ event: EventSummaryView }>(`/api/events/${encodeURIComponent(eventId)}`);
  return page.event;
}

export function fetchAttendees(
  eventId: string,
  status: "confirmed" | "waitlisted",
  cursor?: string,
): Promise<AttendeePage> {
  const query = new URLSearchParams({ status });
  if (cursor !== undefined) query.set("cursor", cursor);
  return call<AttendeePage>(`/api/events/${encodeURIComponent(eventId)}/attendees?${query.toString()}`);
}

export function postSignUp(eventId: string, name: string, email: string): Promise<SignUpResult> {
  return postJson<SignUpResult>(`/api/events/${encodeURIComponent(eventId)}/signups`, { name, email });
}

export function postCancel(eventId: string, attendeeId: string, email: string): Promise<{ promoted: string | null }> {
  return postJson(`/api/events/${encodeURIComponent(eventId)}/signups/${encodeURIComponent(attendeeId)}/cancel`, { email });
}
