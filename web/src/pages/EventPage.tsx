import { useCallback, useEffect, useRef, useState, type SyntheticEvent } from "react";
import { ApiError } from "../api/client";
import { useEventStream } from "../hooks/useEventStream";
import { clearMySignup, loadMySignup, saveMySignup, type MySignup } from "../lib/mySignup";
import {
  fetchAttendees,
  fetchSummary,
  postCancel,
  postSignUp,
  type AttendeePage,
  type EventSummaryView,
  type SignUpResult,
} from "./EventPageApi";
import { Badge } from "../components/Badge";
import { Banner } from "../components/Banner";
import { Button } from "../components/Button";
import { Card } from "../components/Card";
import { Field, INPUT_CLASS } from "../components/Field";
import { ArrowLeftIcon, CalendarIcon, UsersIcon } from "../components/icons";
import { ProgressBar } from "../components/ProgressBar";
import { Skeleton } from "../components/Skeleton";
import { AttendeeList } from "./AttendeeList";
import { SignUpResultMessage } from "./EventPageParts";

interface FormErrors {
  name?: string;
  email?: string;
}

function validateForm(name: string, email: string): FormErrors {
  const errors: FormErrors = {};
  if (name.trim().length === 0) errors.name = "Enter your name.";
  const trimmedEmail = email.trim();
  if (trimmedEmail.length === 0 || !trimmedEmail.includes("@")) errors.email = "Enter your email address.";
  return errors;
}

const BACK_LINK_CLASS =
  "inline-flex min-h-10 items-center gap-1.5 rounded-lg text-sm font-medium text-indigo-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600";

function BackLink() {
  return (
    <a href="#/" className={BACK_LINK_CLASS}>
      <ArrowLeftIcon className="h-4 w-4" />
      All events
    </a>
  );
}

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
  const [fieldErrors, setFieldErrors] = useState<FormErrors>({});
  const [liveMessage, setLiveMessage] = useState("");

  const latest = useRef(0);
  const announceNext = useRef(false);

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
      if (announceNext.current) {
        announceNext.current = false;
        setLiveMessage(`Seats updated: ${String(s.seatsLeft)} seats left, ${String(s.waitlistLength)} on the waitlist`);
      }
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

  useEventStream(id, () => {
    announceNext.current = true;
    void refresh();
  });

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
    const validation = validateForm(name, email);
    setFieldErrors(validation);
    if (validation.name !== undefined || validation.email !== undefined) return;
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
    if (loadError !== null) {
      return (
        <div className="space-y-4">
          <BackLink />
          <Banner tone="error" role="alert">{loadError}</Banner>
        </div>
      );
    }
    return (
      <div role="status" className="space-y-4">
        <span className="sr-only">Loading...</span>
        <Skeleton className="h-8 w-1/2" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  const soldOut = summary.seatsLeft <= 0;

  return (
    <div className="space-y-6">
      <BackLink />
      <p aria-live="polite" className="sr-only">{liveMessage}</p>
      {loadError !== null && <Banner tone="error" role="alert">{loadError}</Banner>}

      <div className="grid gap-6 lg:grid-cols-[1fr_24rem] lg:items-start">
        <Card className="lg:col-start-1 lg:row-start-1">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">{summary.title}</h1>
            {soldOut && <Badge tone="amber">Full</Badge>}
          </div>
          <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-700">
            <p className="flex items-center gap-2">
              <CalendarIcon className="h-5 w-5 text-slate-500" />
              <span>{new Date(summary.startsAt).toLocaleString()}</span>
            </p>
            <p className="flex items-center gap-2">
              <UsersIcon className="h-5 w-5 text-slate-500" />
              <span>Capacity {summary.capacity}</span>
            </p>
          </div>
          <div className="mt-6">
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-sm font-semibold text-slate-900">
                {summary.seatsLeft} of {summary.capacity} seats left
              </p>
              <p className="text-sm text-slate-600">Waitlist {summary.waitlistLength}</p>
            </div>
            <ProgressBar value={summary.seatsLeft} max={summary.capacity} label="Seats left" />
          </div>
        </Card>

        <Card className="lg:sticky lg:top-24 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <h2 className="text-lg font-semibold text-slate-900">Sign up</h2>
          <p className="mt-1 text-sm text-slate-600">
            {soldOut ? "This event is full. You can join the waitlist." : "Reserve your seat in a few seconds."}
          </p>
          <form className="mt-5 space-y-4" onSubmit={(e) => { void onSubmit(e); }} noValidate>
            <Field label="Name" error={fieldErrors.name}>
              {({ id, describedBy, invalid }) => (
                <input
                  id={id}
                  className={INPUT_CLASS}
                  autoComplete="name"
                  value={name}
                  onChange={(e) => { setName(e.target.value); }}
                  maxLength={100}
                  required
                  aria-invalid={invalid}
                  aria-describedby={describedBy}
                />
              )}
            </Field>
            <Field label="Email" error={fieldErrors.email}>
              {({ id, describedBy, invalid }) => (
                <input
                  id={id}
                  type="email"
                  className={INPUT_CLASS}
                  autoComplete="email"
                  value={email}
                  onChange={(e) => { setEmail(e.target.value); }}
                  required
                  aria-invalid={invalid}
                  aria-describedby={describedBy}
                />
              )}
            </Field>
            <Button type="submit" fullWidth loading={submitting}>
              {submitting ? "Signing up..." : "Sign up"}
            </Button>
          </form>

          <div className="mt-4 space-y-3">
            {formError !== null && <Banner tone="error" role="alert">{formError}</Banner>}
            {result !== null && <SignUpResultMessage result={result} />}
            {notice !== null && <Banner tone="success" role="status">{notice}</Banner>}
            {mine !== null && (
              <Button variant="danger" fullWidth onClick={() => { void onCancel(); }}>
                Cancel my spot
              </Button>
            )}
          </div>
        </Card>

        <div className="grid gap-6 md:grid-cols-2 lg:col-start-1 lg:row-start-2">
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
        </div>
      </div>
    </div>
  );
}
