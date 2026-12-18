export class ValidationError extends Error {
  constructor(public readonly fields: Record<string, string>) {
    super(`Validation failed: ${Object.keys(fields).join(", ")}`);
    this.name = "ValidationError";
  }
}

export class NotFoundError extends Error {
  constructor(what: string) {
    super(`${what} not found`);
    this.name = "NotFoundError";
  }
}

export class DuplicateEmailError extends Error {
  constructor() {
    super("Email already signed up for this event");
    this.name = "DuplicateEmailError";
  }
}

export class UnavailableError extends Error {
  constructor(message = "Service unavailable") {
    super(message);
    this.name = "UnavailableError";
  }
}
