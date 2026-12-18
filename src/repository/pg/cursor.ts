import { ValidationError } from "../../domain/errors.js";

export function encodeCursor(value: unknown): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

export function decodeCursor(cursor: string): unknown {
  try {
    return JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    throw new ValidationError({ cursor: "cursor is invalid" });
  }
}

const TIMESTAMP = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d{1,6})?[+-]\d{2}(:\d{2})?$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function decodeEventCursor(cursor: string): { startsAt: string; id: string } {
  const value = decodeCursor(cursor);
  if (
    Array.isArray(value) &&
    typeof value[0] === "string" &&
    TIMESTAMP.test(value[0]) &&
    typeof value[1] === "string" &&
    UUID.test(value[1])
  ) {
    return { startsAt: value[0], id: value[1] };
  }
  throw new ValidationError({ cursor: "cursor is invalid" });
}

export function decodeSeqCursor(cursor: string): string {
  const value = decodeCursor(cursor);
  if (typeof value === "string" && /^\d{1,18}$/.test(value)) return value;
  throw new ValidationError({ cursor: "cursor is invalid" });
}
