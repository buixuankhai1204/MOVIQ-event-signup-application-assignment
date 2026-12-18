import { useEffect, useState } from "react";
import "./pages/EventList.css";
import { AdminCreateEvent } from "./pages/AdminCreateEvent";
import { EventList } from "./pages/EventList";

export type Route =
  | { name: "list" }
  | { name: "admin" }
  | { name: "event"; id: string }
  | { name: "notFound" };

export function parseRoute(hash: string): Route {
  const segments = hash.replace(/^#/, "").split("/").filter((segment) => segment.length > 0);
  const [first, second] = segments;
  if (first === undefined) return { name: "list" };
  if (first === "admin" && segments.length === 1) return { name: "admin" };
  if (first === "events" && second !== undefined && segments.length === 2) {
    return { name: "event", id: second };
  }
  return { name: "notFound" };
}

function currentRoute(): Route {
  return parseRoute(window.location.hash);
}

export function App() {
  const [route, setRoute] = useState<Route>(currentRoute);

  useEffect(() => {
    const onHashChange = () => { setRoute(currentRoute()); };
    window.addEventListener("hashchange", onHashChange);
    return () => { window.removeEventListener("hashchange", onHashChange); };
  }, []);

  return (
    <>
      <header className="app-header">
        <strong>Seats</strong>
        <nav>
          <a href="#/">Events</a>
          <a href="#/admin">Admin</a>
        </nav>
      </header>
      <main>
        {route.name === "list" && <EventList />}
        {route.name === "admin" && <AdminCreateEvent />}
        {/* T8: replace this placeholder with the event page for route.name === "event" */}
        {route.name === "event" && <p>Event page coming</p>}
        {route.name === "notFound" && <p>Page not found.</p>}
      </main>
    </>
  );
}
