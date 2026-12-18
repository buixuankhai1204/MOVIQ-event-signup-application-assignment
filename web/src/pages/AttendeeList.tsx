import { Button } from "../components/Button";
import { Card } from "../components/Card";
import type { AttendeeItem } from "./EventPageApi";

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter((part) => part.length > 0);
  const first = parts[0]?.[0] ?? "?";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return `${first}${last}`.toUpperCase();
}

interface AttendeeListProps {
  title: string;
  items: AttendeeItem[];
  nextCursor: string | null;
  showPosition: boolean;
  onMore: () => void;
}

export function AttendeeList({ title, items, nextCursor, showPosition, onMore }: AttendeeListProps) {
  return (
    <Card>
      <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
      {items.length === 0 ? (
        <p className="mt-3 text-sm text-slate-600">Nobody yet.</p>
      ) : (
        <ol className="mt-4 divide-y divide-slate-100">
          {items.map((item) => (
            <li key={item.id} className="flex items-center gap-3 py-2.5">
              {showPosition && item.position !== undefined ? (
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-100 text-sm font-semibold text-amber-900">
                  {item.position}
                  <span className="sr-only">.</span>
                </span>
              ) : (
                <span
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-xs font-semibold text-indigo-800"
                  aria-hidden="true"
                >
                  {initialsOf(item.name)}
                </span>
              )}
              <span className="min-w-0 truncate text-sm font-medium text-slate-800">{item.name}</span>
            </li>
          ))}
        </ol>
      )}
      {nextCursor !== null && (
        <div className="mt-4">
          <Button variant="secondary" fullWidth onClick={onMore}>Load more</Button>
        </div>
      )}
    </Card>
  );
}
