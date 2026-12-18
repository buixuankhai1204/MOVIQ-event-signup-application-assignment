import { useCallback, useEffect, useRef, useState, type SyntheticEvent } from "react";
import { ApiError } from "../api/client";
import { useEventStream } from "../hooks/useEventStream";
import { clearMySignup, loadMySignup, saveMySignup, type MySignup } from "../lib/mySignup";
import {
  fetchAttendees,
  fetchSummary,
  postCancel,
  postSignUp,
  type AttendeeItem,
  type AttendeePage,
  type EventSummaryView,
  type SignUpResult,
} from "./EventPageApi";
import { SignUpResultMessage } from "./EventPageParts";

type Status = "confirmed" | "waitlisted";

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

function signUpError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 409) {
      return "This email already has a sign-up for this event. An email can sign up once, even after cancelling.";
    }
    if (error.status === 503) return "Sign-up is temporarily unavailable. Please try again later.";
  }
  return messageOf(error);
}

function AttendeeList({
  title,
  items,
  nextCursor,
  showPosition,
  onMore,
}: {
  title: string;
  items: AttendeeItem[];
  nextCursor: string | null;
  showPosition: boolean;
  onMore: () => void;
}) {
  return (
    <section>
      <h2>{title}</h2>
      {items.length === 0 ? (
        <p className="meta">Nobody yet.</p>
      ) : (
        <ol className="event-list">
          {items.map((item) => (
            <li key={item.id}>
              {showPosition && item.position !== undefined ? `${String(item.position)}. ` : ""}
              {item.name}
            </li>
          ))}
        </ol>
      )}
      {nextCursor !== null && (
        <button type="button" onClick={onMore}>Load more</button>
      )}
    </section>
  );
}

export function EventPage({ id }: { id: string }) {
  const [summary, setSummary] = useState<EventSummaryView | null>(null);
  const [confirmed, setConfirmed] = useState<AttendeePage>({ items: [], nextCursor: null });
  const [waitlist, setWaitlist] = useState<AttendeePage>({ items: [], nextCursor: null });
  const [loadError, setLoadError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [result, setResult] = useState<SignUpResult | null>(null);
  const [mine, setMine] = useState<MySignup | null>(() => loadMySignup(id));
  const [notice, setNotice] = useState<string | null>(null);

  const latest = useRef(0);

  const refresh = useCallback(async () => {
    const ticket = ++latest.current;
    try {
      const [s, c, w] = await Promise.all([
        fetchSummary(id),
        fetchAttendees(id, "confirmed"),
        fetchAttendees(id, "waitlisted"),
      ]);
      if (ticket !== latest.current) return;
      setSummary(s);
      setConfirmed(c);
      setWaitlist(w);
      setLoadError(null);
    } catch (error) {
      if (ticket !== latest.current) return;
      if (error instanceof ApiError && error.status === 404) {
        clearMySignup(id);
        setMine(null);
        setLoadError("Event not found.");
      } else {
        setLoadError(messageOf(error));
      }
    }
  }, [id]);

  useEffect(() => {
    setMine(loadMySignup(id));
    setResult(null);
    setNotice(null);
    void refresh();
  }, [id, refresh]);

  useEventStream(id, () => { void refresh(); });

  async function loadMore(status: Status) {
    const page = status === "confirmed" ? confirmed : waitlist;
    if (page.nextCursor === null) return;
    try {
      const next = await fetchAttendees(id, status, page.nextCursor);
      const merge = (prev: AttendeePage): AttendeePage => ({
        items: [...prev.items, ...next.items],
        nextCursor: next.nextCursor,
      });
      if (status === "confirmed") setConfirmed(merge);
      else setWaitlist(merge);
    } catch (error) {
      setLoadError(messageOf(error));
    }
  }

  async function onSubmit(event: SyntheticEvent) {
    event.preventDefault();
    setSubmitting(true);
    setFormError(null);
    setNotice(null);
    try {
      const trimmedEmail = email.trim();
      const created = await postSignUp(id, name.trim(), trimmedEmail);
      const stored = { attendeeId: created.attendeeId, email: trimmedEmail };
      saveMySignup(id, stored);
      setMine(stored);
      setResult(created);
      setName("");
      setEmail("");
      await refresh();
    } catch (error) {
      setFormError(signUpError(error));
    } finally {
      setSubmitting(false);
    }
  }

  async function onCancel() {
    if (mine === null) return;
    setFormError(null);
    try {
      await postCancel(id, mine.attendeeId, mine.email);
      clearMySignup(id);
      setMine(null);
      setResult(null);
      setNotice("Your spot was cancelled.");
      await refresh();
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        clearMySignup(id);
        setMine(null);
        setResult(null);
        setNotice("This sign-up is no longer valid, so it was removed from this browser.");
      } else if (error instanceof ApiError && error.status === 503) {
        setFormError("Cancelling is temporarily unavailable. Please try again later.");
      } else {
        setFormError(messageOf(error));
      }
    }
  }

  if (summary === null) {
    return loadError !== null ? <p className="error" role="alert">{loadError}</p> : <p>Loading...</p>;
  }

  return (
    <>
      <h1>{summary.title}</h1>
      <p className="meta">{new Date(summary.startsAt).toLocaleString()}</p>
      <p>
        Capacity {summary.capacity} · Seats left {summary.seatsLeft} · Waitlist {summary.waitlistLength}
      </p>
      {loadError !== null && <p className="error" role="alert">{loadError}</p>}

      <section>
        <h2>Sign up</h2>
        <form className="admin-form" onSubmit={(e) => { void onSubmit(e); }}>
          <label>
            Name
            <input value={name} onChange={(e) => { setName(e.target.value); }} maxLength={100} required />
          </label>
          <label>
            Email
            <input type="email" value={email} onChange={(e) => { setEmail(e.target.value); }} required />
          </label>
          <button type="submit" disabled={submitting}>{submitting ? "Signing up..." : "Sign up"}</button>
        </form>
        {formError !== null && <p className="error" role="alert">{formError}</p>}
        {result !== null && <SignUpResultMessage result={result} />}
        {notice !== null && <p role="status">{notice}</p>}
        {mine !== null && <button type="button" onClick={() => { void onCancel(); }}>Cancel my spot</button>}
      </section>

      <AttendeeList
        title="Confirmed"
        items={confirmed.items}
        nextCursor={confirmed.nextCursor}
        showPosition={false}
        onMore={() => { void loadMore("confirmed"); }}
      />
      <AttendeeList
        title="Waitlist"
        items={waitlist.items}
        nextCursor={waitlist.nextCursor}
        showPosition
        onMore={() => { void loadMore("waitlisted"); }}
      />
    </>
  );
}
