import { useEffect, useRef } from "react";
import { API_BASE } from "../api/client";

export function useEventStream(eventId: string, onChange: () => void): void {
  const callback = useRef(onChange);
  useEffect(() => {
    callback.current = onChange;
  });

  useEffect(() => {
    const source = new EventSource(`${API_BASE}/api/events/${encodeURIComponent(eventId)}/stream`);
    let opened = false;
    const notify = () => { callback.current(); };
    source.addEventListener("seats", notify);
    source.onopen = () => {
      if (opened) notify();
      opened = true;
    };
    return () => {
      source.removeEventListener("seats", notify);
      source.close();
    };
  }, [eventId]);
}
