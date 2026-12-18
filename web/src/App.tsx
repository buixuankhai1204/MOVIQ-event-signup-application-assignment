import { useEffect, useState } from "react";
import { Header } from "./components/Header";
import { AdminCreateEvent } from "./pages/AdminCreateEvent";
import { EventList } from "./pages/EventList";
import { EventPage } from "./pages/EventPage";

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
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(second)) {
      return { name: "notFound" };
    }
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
      <Header route={route} />
      <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
        {route.name === "list" && <EventList />}
        {route.name === "admin" && <AdminCreateEvent />}
        {route.name === "event" && <EventPage key={route.id} id={route.id} />}
        {route.name === "notFound" && (
          <div className="mx-auto max-w-md rounded-2xl bg-white p-8 text-center shadow-sm ring-1 ring-slate-200">
            <h1 className="text-xl font-semibold text-slate-900">Page not found</h1>
            <p className="mt-2 text-sm text-slate-600">Event or page not found.</p>
            <a href="#/" className="mt-4 inline-block text-sm font-semibold text-indigo-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600">
              Back to events
            </a>
          </div>
        )}
      </main>
    </>
  );
}
