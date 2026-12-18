export function Skeleton({ className }: { className?: string }) {
  return <div className={`rounded-md bg-slate-200 motion-safe:animate-pulse ${className ?? ""}`} />;
}

export function EventCardSkeleton() {
  return (
    <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200" aria-hidden="true">
      <Skeleton className="h-5 w-3/4" />
      <Skeleton className="mt-4 h-4 w-1/2" />
      <Skeleton className="mt-3 h-4 w-1/3" />
    </div>
  );
}
