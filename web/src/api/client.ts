import type {
  CreatedEvent,
  ErrorBody,
  EventPageResult,
  NewEventBody,
  SearchParams,
} from "./types";

const DEFAULT_API_BASE = "http://localhost:3000";

const configuredBase: unknown = import.meta.env.VITE_API_BASE;
export const API_BASE: string =
  typeof configuredBase === "string" && configuredBase.length > 0 ? configuredBase : DEFAULT_API_BASE;

export class ApiError extends Error {
  readonly status: number;
  readonly fields: Record<string, string> | undefined;

  constructor(status: number, message: string, fields?: Record<string, string>) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.fields = fields;
  }
}

function isErrorBody(value: unknown): value is ErrorBody {
  return typeof value === "object" && value !== null && "error" in value && typeof value.error === "string";
}

function fieldsOf(body: ErrorBody): Record<string, string> | undefined {
  const fields: unknown = body.fields;
  if (typeof fields !== "object" || fields === null) return undefined;
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (typeof value === "string") out[key] = value;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

async function request<T>(path: string, init: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, init);
  } catch {
    throw new ApiError(0, "The server could not be reached. Check your connection and try again.");
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    if (isErrorBody(body)) {
      throw new ApiError(response.status, body.error, fieldsOf(body));
    }
    throw new ApiError(response.status, `Request failed with status ${String(response.status)}.`);
  }
  if (typeof body !== "object" || body === null) {
    throw new ApiError(response.status, "The server sent an unexpected response.");
  }
  return body as T;
}

export function searchEvents(params: SearchParams): Promise<EventPageResult> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") query.set(key, String(value));
  }
  const suffix = query.toString();
  return request<EventPageResult>(`/api/events${suffix.length > 0 ? `?${suffix}` : ""}`, {
    method: "GET",
    headers: { Accept: "application/json" },
  });
}

export function createEvent(adminToken: string, body: NewEventBody): Promise<CreatedEvent> {
  return request<CreatedEvent>("/api/events", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      "X-Admin-Token": adminToken,
    },
    body: JSON.stringify(body),
  });
}
