export interface MySignup {
  attendeeId: string;
  email: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function key(eventId: string): string {
  return `seats:mySignup:${eventId}`;
}

export function saveMySignup(eventId: string, value: MySignup): void {
  try {
    sessionStorage.setItem(key(eventId), JSON.stringify(value));
  } catch {
    return;
  }
}

export function loadMySignup(eventId: string): MySignup | null {
  try {
    const raw = sessionStorage.getItem(key(eventId));
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return null;
    const { attendeeId, email } = parsed as Record<string, unknown>;
    if (typeof attendeeId !== "string" || typeof email !== "string") return null;
    if (!UUID.test(attendeeId)) return null;
    return { attendeeId, email };
  } catch {
    return null;
  }
}

export function clearMySignup(eventId: string): void {
  try {
    sessionStorage.removeItem(key(eventId));
  } catch {
    return;
  }
}
