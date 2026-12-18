import { useEffect, useRef, useState, type SyntheticEvent } from "react";
import { searchEvents } from "../api/client";
import { Badge } from "../components/Badge";
import { Banner } from "../components/Banner";
import { Button } from "../components/Button";
import { Card } from "../components/Card";
import { INPUT_CLASS, Field } from "../components/Field";
import { CalendarIcon, SearchIcon, UsersIcon } from "../components/icons";
import { EventCardSkeleton } from "../components/Skeleton";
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
      <div className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">Events</h1>
        <p className="mt-2 max-w-2xl text-base text-slate-600">
          Find an event, grab a seat, or join the waitlist if it is full.
        </p>
      </div>

      <Card className="mb-8">
        <form onSubmit={applyFilters} aria-label="Filter events" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr_auto] lg:items-end">
          <Field label="Title">
            {({ id }) => (
              <div className="relative">
                <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500" />
                <input
                  id={id}
                  type="search"
                  name="q"
                  maxLength={100}
                  placeholder="Search by title"
                  className={`${INPUT_CLASS} pl-10`}
                  value={draft.q}
                  onChange={(event) => { setDraft({ ...draft, q: event.target.value }); }}
                />
              </div>
            )}
          </Field>
          <Field label="State">
            {({ id }) => (
              <select
                id={id}
                name="state"
                className={INPUT_CLASS}
                value={draft.state}
                onChange={(event) => { setDraft({ ...draft, state: event.target.value as Filters["state"] }); }}
              >
                <option value="">All</option>
                <option value="upcoming">Upcoming</option>
                <option value="past">Past</option>
                <option value="full">Full</option>
              </select>
            )}
          </Field>
          <Field label="From">
            {({ id }) => (
              <input
                id={id}
                type="date"
                name="from"
                className={INPUT_CLASS}
                value={draft.from}
                onChange={(event) => { setDraft({ ...draft, from: event.target.value }); }}
              />
            )}
          </Field>
          <Field label="To">
            {({ id }) => (
              <input
                id={id}
                type="date"
                name="to"
                className={INPUT_CLASS}
                value={draft.to}
                onChange={(event) => { setDraft({ ...draft, to: event.target.value }); }}
              />
            )}
          </Field>
          <Button type="submit" className="sm:col-span-2 lg:col-span-1">Search</Button>
        </form>
      </Card>

      {error !== null && (
        <div className="mb-6">
          <Banner
            tone="error"
            role="alert"
            action={<Button variant="secondary" className="min-h-10" onClick={() => { setFilters({ ...filters }); }}>Retry</Button>}
          >
            {error}
          </Banner>
        </div>
      )}

      {loading && (
        <div role="status" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <span className="sr-only">Loading events…</span>
          <EventCardSkeleton />
          <EventCardSkeleton />
          <EventCardSkeleton />
        </div>
      )}

      {!loading && error === null && items.length === 0 && (
        <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-white px-6 py-14 text-center">
          <CalendarIcon className="mx-auto h-10 w-10 text-slate-400" />
          <p className="mt-3 text-base font-semibold text-slate-900">No events match these filters.</p>
          <p className="mt-1 text-sm text-slate-600">Try a different title, state or date range.</p>
        </div>
      )}

      {!loading && items.length > 0 && (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((event) => (
            <li key={event.id} className="group relative rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 transition hover:-translate-y-0.5 hover:shadow-md hover:ring-indigo-300 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-indigo-600 motion-reduce:transform-none">
              <div className="flex items-start justify-between gap-3">
                <h2 className="text-lg font-semibold leading-snug text-slate-900">
                  <a
                    href={`#/events/${event.id}`}
                    className="after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none group-hover:text-indigo-700"
                  >
                    {event.title}
                  </a>
                </h2>
                {event.waitlistLength > 0 && <Badge tone="amber">Full</Badge>}
              </div>
              <p className="mt-4 flex items-center gap-2 text-sm text-slate-700">
                <CalendarIcon className="h-4 w-4 text-slate-500" />
                <span>{new Date(event.startsAt).toLocaleString()}</span>
              </p>
              <p className="mt-2 flex items-center gap-2 text-sm text-slate-700">
                <UsersIcon className="h-4 w-4 text-slate-500" />
                <span>Capacity {event.capacity}</span>
              </p>
              {event.waitlistLength > 0 && (
                <p className="mt-3 text-sm font-medium text-amber-800">Waitlist open</p>
              )}
            </li>
          ))}
        </ul>
      )}

      {!loading && nextCursor !== null && (
        <div className="mt-8 flex justify-center">
          <Button variant="secondary" onClick={() => { void loadMore(); }} loading={loadingMore}>
            {loadingMore ? "Loading…" : "Load more"}
          </Button>
        </div>
      )}
    </section>
  );
}
