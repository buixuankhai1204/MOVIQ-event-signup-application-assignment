export type EventState = "upcoming" | "past" | "full";

export interface EventSummary {
  id: string;
  title: string;
  startsAt: string;
  capacity: number;
  confirmedCount: number;
  seatsLeft: number;
  waitlistLength: number;
}

export interface EventPageResult {
  items: EventSummary[];
  nextCursor: string | null;
}

export interface SearchParams {
  q?: string;
  state?: EventState;
  from?: string;
  to?: string;
  limit?: number;
  cursor?: string;
}

export interface CreatedEvent {
  id: string;
  title: string;
  startsAt: string;
  capacity: number;
  seatsLeft: number;
  waitlistLength: number;
}

export interface NewEventBody {
  title: string;
  starts_at: string;
  capacity: number;
}

export interface ErrorBody {
  error: string;
  fields?: Record<string, string>;
  requestId?: string;
}
