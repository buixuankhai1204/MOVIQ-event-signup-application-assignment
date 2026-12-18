import { useState, type SyntheticEvent } from "react";
import { ApiError, createEvent } from "../api/client";
import { Banner } from "../components/Banner";
import { Button } from "../components/Button";
import { Card } from "../components/Card";
import { Field, INPUT_CLASS } from "../components/Field";
import { EyeIcon } from "../components/icons";
import type { CreatedEvent } from "../api/types";

const TOKEN_KEY = "adminToken";
const MIN_CAPACITY = 1;
const MAX_CAPACITY = 100_000;
const MAX_TITLE_LENGTH = 150;

interface FormValues {
  title: string;
  startsAt: string;
  capacity: string;
}

type FormErrors = Partial<Record<keyof FormValues | "token", string>>;

interface ValidInput {
  title: string;
  startsAt: string;
  capacity: number;
}

function readStoredToken(): string {
  try {
    return window.sessionStorage.getItem(TOKEN_KEY) ?? "";
  } catch {
    return "";
  }
}

function storeToken(token: string): void {
  try {
    if (token.length === 0) {
      window.sessionStorage.removeItem(TOKEN_KEY);
    } else {
      window.sessionStorage.setItem(TOKEN_KEY, token);
    }
  } catch {
    return;
  }
}

function validate(token: string, values: FormValues, now: Date): { errors: FormErrors; input?: ValidInput } {
  const errors: FormErrors = {};
  if (token.trim().length === 0) errors.token = "Enter the admin token.";

  const title = values.title.trim();
  if (title.length === 0 || title.length > MAX_TITLE_LENGTH) {
    errors.title = `Title must be 1 to ${String(MAX_TITLE_LENGTH)} characters.`;
  }

  let startsAt = "";
  if (values.startsAt.length === 0) {
    errors.startsAt = "Choose a date and time.";
  } else {
    const date = new Date(values.startsAt);
    if (Number.isNaN(date.getTime())) {
      errors.startsAt = "Enter a valid date and time.";
    } else if (date.getTime() <= now.getTime()) {
      errors.startsAt = "The start must be in the future.";
    } else {
      startsAt = date.toISOString();
    }
  }

  const capacityText = values.capacity.trim();
  const capacity = Number(capacityText);
  if (
    capacityText.length === 0 ||
    !Number.isInteger(capacity) ||
    capacity < MIN_CAPACITY ||
    capacity > MAX_CAPACITY
  ) {
    errors.capacity = `Capacity must be a whole number from ${String(MIN_CAPACITY)} to ${String(MAX_CAPACITY)}.`;
  }

  if (Object.keys(errors).length > 0) return { errors };
  return { errors, input: { title, startsAt, capacity } };
}

function serverMessageOf(error: unknown): string {
  if (!(error instanceof ApiError)) return "The event could not be created. Please try again.";
  const details = error.fields === undefined ? [] : Object.values(error.fields);
  return details.length > 0 ? `${error.message}: ${details.join("; ")}` : error.message;
}

const EMPTY_VALUES: FormValues = { title: "", startsAt: "", capacity: "" };

export function AdminCreateEvent() {
  const [token, setToken] = useState<string>(readStoredToken);
  const [values, setValues] = useState<FormValues>(EMPTY_VALUES);
  const [errors, setErrors] = useState<FormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedEvent | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [showToken, setShowToken] = useState(false);

  function changeToken(value: string) {
    setToken(value);
    storeToken(value);
  }

  function update(key: keyof FormValues, value: string) {
    setValues((previous) => ({ ...previous, [key]: value }));
  }

  async function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setServerError(null);
    setCreated(null);
    const result = validate(token, values, new Date());
    setErrors(result.errors);
    const input = result.input;
    if (input === undefined) return;

    setSubmitting(true);
    try {
      const createdEvent = await createEvent(token.trim(), {
        title: input.title,
        starts_at: input.startsAt,
        capacity: input.capacity,
      });
      setCreated(createdEvent);
      setValues(EMPTY_VALUES);
    } catch (err: unknown) {
      setServerError(serverMessageOf(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="mx-auto max-w-2xl">
      <div className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">Create event</h1>
        <p className="mt-2 text-base text-slate-600">Publish a new event with a fixed number of seats.</p>
      </div>

      <form onSubmit={(event) => { void submit(event); }} noValidate className="space-y-6">
        <Card>
          <h2 className="text-lg font-semibold text-slate-900">Admin access</h2>
          <p className="mt-1 mb-4 text-sm text-slate-600">The token stays in this browser tab only.</p>
          <Field label="Admin token" error={errors.token} hint="Ask the organiser if you do not have one.">
            {({ id, describedBy, invalid }) => (
              <input
                id={id}
                type={showToken ? "text" : "password"}
                name="token"
                autoComplete="off"
                className={`${INPUT_CLASS} pr-12`}
                value={token}
                onChange={(event) => { changeToken(event.target.value); }}
                aria-invalid={invalid}
                aria-describedby={describedBy}
              />
            )}
          </Field>
          <button
            type="button"
            onClick={() => { setShowToken((previous) => !previous); }}
            aria-pressed={showToken}
            className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-lg px-2 text-sm font-medium text-indigo-700 hover:bg-indigo-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
          >
            <EyeIcon off={showToken} className="h-5 w-5" />
            {showToken ? "Hide token" : "Show token"}
          </button>
        </Card>

        <Card>
          <h2 className="text-lg font-semibold text-slate-900">Event details</h2>
          <div className="mt-4 space-y-5">
            <Field label="Title" error={errors.title} hint={`Up to ${String(MAX_TITLE_LENGTH)} characters.`}>
              {({ id, describedBy, invalid }) => (
                <input
                  id={id}
                  type="text"
                  name="title"
                  className={INPUT_CLASS}
                  value={values.title}
                  onChange={(event) => { update("title", event.target.value); }}
                  aria-invalid={invalid}
                  aria-describedby={describedBy}
                />
              )}
            </Field>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Starts at" error={errors.startsAt} hint="Must be in the future.">
                {({ id, describedBy, invalid }) => (
                  <input
                    id={id}
                    type="datetime-local"
                    name="startsAt"
                    className={INPUT_CLASS}
                    value={values.startsAt}
                    onChange={(event) => { update("startsAt", event.target.value); }}
                    aria-invalid={invalid}
                    aria-describedby={describedBy}
                  />
                )}
              </Field>
              <Field label="Capacity" error={errors.capacity} hint={`${String(MIN_CAPACITY)} to ${MAX_CAPACITY.toLocaleString("en-US")} seats.`}>
                {({ id, describedBy, invalid }) => (
                  <input
                    id={id}
                    type="number"
                    name="capacity"
                    inputMode="numeric"
                    min={MIN_CAPACITY}
                    max={MAX_CAPACITY}
                    step={1}
                    className={INPUT_CLASS}
                    value={values.capacity}
                    onChange={(event) => { update("capacity", event.target.value); }}
                    aria-invalid={invalid}
                    aria-describedby={describedBy}
                  />
                )}
              </Field>
            </div>
          </div>
          <div className="mt-6">
            <Button type="submit" loading={submitting} fullWidth className="sm:w-auto">
              {submitting ? "Creating…" : "Create event"}
            </Button>
          </div>
        </Card>
      </form>

      <div className="mt-6 space-y-4">
        {serverError !== null && <Banner tone="error" role="alert">{serverError}</Banner>}

        {created !== null && (
          <Banner tone="success" role="status">
            Created “{created.title}”.{" "}
            <a href={`#/events/${created.id}`} className="font-semibold underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700">
              Open event
            </a>
          </Banner>
        )}
      </div>
    </section>
  );
}
