const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function assertUuid(eventId: string): string {
  if (!UUID.test(eventId)) throw new Error("invalid event id");
  return eventId;
}

export const seatKey = (eventId: string): string => `seats:{${assertUuid(eventId)}}:taken`;
export const channelKey = (eventId: string): string => `evt:{${assertUuid(eventId)}}:updates`;
