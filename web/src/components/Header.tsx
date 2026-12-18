import type { Route } from "../App";

interface NavLinkProps {
  href: string;
  active: boolean;
  label: string;
}

function NavLink({ href, active, label }: NavLinkProps) {
  const state = active ? "bg-indigo-50 text-indigo-700" : "text-slate-700 hover:bg-slate-100 hover:text-slate-900";
  return (
    <a
      href={href}
      aria-current={active ? "page" : undefined}
      className={`inline-flex min-h-10 items-center rounded-lg px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 ${state}`}
    >
      {label}
    </a>
  );
}

export function Header({ route }: { route: Route }) {
  return (
    <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <a
          href="#/"
          className="flex items-center gap-2 rounded-lg text-lg font-bold tracking-tight text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-sm text-white" aria-hidden="true">
            S
          </span>
          Seats
        </a>
        <nav aria-label="Main" className="flex items-center gap-1">
          <NavLink href="#/" label="Events" active={route.name === "list" || route.name === "event"} />
          <NavLink href="#/admin" label="Admin" active={route.name === "admin"} />
        </nav>
      </div>
    </header>
  );
}
