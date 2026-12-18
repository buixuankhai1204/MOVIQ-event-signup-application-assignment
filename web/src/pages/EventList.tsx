import { useEffect, useRef, useState, type SyntheticEvent } from "react";
import { searchEvents } from "../api/client";
import type { EventState, EventSummary, SearchParams } from "../api/types";

interface Filters {
  q: string;
  state: "" | EventState;
  from: string;
  to: string;
}

const EMPTY_FILTERS: Filters = { q: "", state: "", from: "", to: "" };

function startOfDay(date: string): string {
  return new Date(`${date}T00:00:00`).toISOString();
}

function endOfDay(date: string): string {
  return new Date(`${date}T23:59:59.999`).toISOString();
}

function toParams(filters: Filters): SearchParams {
  const params: SearchParams = {};
  const q = filters.q.trim();
  if (q.length > 0) params.q = q;
  if (filters.state !== "") params.state = filters.state;
  if (filters.from !== "") params.from = startOfDay(filters.from);
  if (filters.to !== "") params.to = endOfDay(filters.to);
  return params;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

export function EventList() {
  const [draft, setDraft] = useState<Filters>(EMPTY_FILTERS);
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [items, setItems] = useState<EventSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);

  useEffect(() => {
    const current = ++generation.current;
    setLoading(true);
    setError(null);
    searchEvents(toParams(filters))
      .then((page) => {
        if (current !== generation.current) return;
        setItems(page.items);
        setNextCursor(page.nextCursor);
      })
      .catch((err: unknown) => {
        if (current !== generation.current) return;
        setItems([]);
        setNextCursor(null);
        setError(messageOf(err));
      })
      .finally(() => {
        if (current !== generation.current) return;
        setLoading(false);
      });
  }, [filters]);

  function applyFilters(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setFilters(draft);
  }

  async function loadMore() {
    if (nextCursor === null) return;
    const current = generation.current;
    setLoadingMore(true);
    setError(null);
    try {
      const page = await searchEvents({ ...toParams(filters), cursor: nextCursor });
      if (current !== generation.current) return;
      setItems((previous) => [...previous, ...page.items]);
      setNextCursor(page.nextCursor);
    } catch (err: unknown) {
      if (current !== generation.current) return;
      setError(messageOf(err));
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <section>
      <h1>Events</h1>
      <form className="filters" onSubmit={applyFilters}>
        <label>
          Title
          <input
            type="search"
            name="q"
            maxLength={100}
            value={draft.q}
            onChange={(event) => { setDraft({ ...draft, q: event.target.value }); }}
          />
        </label>
        <label>
          State
          <select
            name="state"
            value={draft.state}
            onChange={(event) => { setDraft({ ...draft, state: event.target.value as Filters["state"] }); }}
          >
            <option value="">All</option>
            <option value="upcoming">Upcoming</option>
            <option value="past">Past</option>
            <option value="full">Full</option>
          </select>
        </label>
        <label>
          From
          <input
            type="date"
            name="from"
            value={draft.from}
            onChange={(event) => { setDraft({ ...draft, from: event.target.value }); }}
          />
        </label>
        <label>
          To
          <input
            type="date"
            name="to"
            value={draft.to}
            onChange={(event) => { setDraft({ ...draft, to: event.target.value }); }}
          />
        </label>
        <button type="submit">Search</button>
      </form>

      {error !== null && <p className="error" role="alert">{error}</p>}

      {loading && <p role="status">Loading events…</p>}

      {!loading && error === null && items.length === 0 && <p>No events match these filters.</p>}

      {!loading && items.length > 0 && (
        <ul className="event-list">
          {items.map((event) => (
            <li key={event.id}>
              <a href={`#/events/${event.id}`}>{event.title}</a>
              <span className="meta">{new Date(event.startsAt).toLocaleString()}</span>
              <span className="meta">Capacity {event.capacity}</span>
              {event.waitlistLength > 0 && <span className="badge">Full</span>}
            </li>
          ))}
        </ul>
      )}

      {!loading && nextCursor !== null && (
        <button type="button" onClick={() => { void loadMore(); }} disabled={loadingMore}>
          {loadingMore ? "Loading…" : "Load more"}
        </button>
      )}
    </section>
  );
}
