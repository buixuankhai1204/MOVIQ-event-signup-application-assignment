import { useState, type FormEvent } from "react";
import { ApiError, createEvent } from "../api/client";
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

  function changeToken(value: string) {
    setToken(value);
    storeToken(value);
  }

  function update<K extends keyof FormValues>(key: K, value: string) {
    setValues((previous) => ({ ...previous, [key]: value }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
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
    <section>
      <h1>Create event</h1>
      <form className="admin-form" onSubmit={(event) => { void submit(event); }} noValidate>
        <label>
          Admin token
          <input
            type="password"
            name="token"
            autoComplete="off"
            value={token}
            onChange={(event) => { changeToken(event.target.value); }}
            aria-invalid={errors.token !== undefined}
          />
        </label>
        {errors.token !== undefined && <p className="field-error">{errors.token}</p>}

        <label>
          Title
          <input
            type="text"
            name="title"
            value={values.title}
            onChange={(event) => { update("title", event.target.value); }}
            aria-invalid={errors.title !== undefined}
          />
        </label>
        {errors.title !== undefined && <p className="field-error">{errors.title}</p>}

        <label>
          Starts at
          <input
            type="datetime-local"
            name="startsAt"
            value={values.startsAt}
            onChange={(event) => { update("startsAt", event.target.value); }}
            aria-invalid={errors.startsAt !== undefined}
          />
        </label>
        {errors.startsAt !== undefined && <p className="field-error">{errors.startsAt}</p>}

        <label>
          Capacity
          <input
            type="number"
            name="capacity"
            inputMode="numeric"
            min={MIN_CAPACITY}
            max={MAX_CAPACITY}
            step={1}
            value={values.capacity}
            onChange={(event) => { update("capacity", event.target.value); }}
            aria-invalid={errors.capacity !== undefined}
          />
        </label>
        {errors.capacity !== undefined && <p className="field-error">{errors.capacity}</p>}

        <button type="submit" disabled={submitting}>
          {submitting ? "Creating…" : "Create event"}
        </button>
      </form>

      {serverError !== null && <p className="error" role="alert">{serverError}</p>}

      {created !== null && (
        <p role="status">
          Created “{created.title}”. <a href={`#/events/${created.id}`}>Open event</a>
        </p>
      )}
    </section>
  );
}
