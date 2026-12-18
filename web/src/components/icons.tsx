interface IconProps {
  className?: string;
}

function base(className: string | undefined): string {
  return className ?? "h-5 w-5";
}

export function CalendarIcon({ className }: IconProps) {
  return (
    <svg className={base(className)} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path fillRule="evenodd" d="M6 2a1 1 0 0 1 1 1v1h6V3a1 1 0 1 1 2 0v1h.5A2.5 2.5 0 0 1 18 6.5v9a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 2 15.5v-9A2.5 2.5 0 0 1 4.5 4H5V3a1 1 0 0 1 1-1ZM4 8v7.5a.5.5 0 0 0 .5.5h11a.5.5 0 0 0 .5-.5V8H4Z" clipRule="evenodd" />
    </svg>
  );
}

export function UsersIcon({ className }: IconProps) {
  return (
    <svg className={base(className)} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path d="M7 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM14.5 9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM1.6 16.2C2 13.6 4.2 12 7 12s5 1.6 5.4 4.2a.8.8 0 0 1-.8.9H2.4a.8.8 0 0 1-.8-.9ZM14 12.2c2.3 0 4 1.2 4.4 3.1a.7.7 0 0 1-.7.8h-4.2c0-1.5-.5-2.8-1.4-3.6.5-.2 1.2-.3 1.9-.3Z" />
    </svg>
  );
}

export function SearchIcon({ className }: IconProps) {
  return (
    <svg className={base(className)} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path fillRule="evenodd" d="M9 3a6 6 0 1 0 3.7 10.7l3.3 3.3a1 1 0 0 0 1.4-1.4l-3.3-3.3A6 6 0 0 0 9 3ZM5 9a4 4 0 1 1 8 0 4 4 0 0 1-8 0Z" clipRule="evenodd" />
    </svg>
  );
}

export function ArrowLeftIcon({ className }: IconProps) {
  return (
    <svg className={base(className)} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path fillRule="evenodd" d="M17 10a1 1 0 0 1-1 1H6.4l3.3 3.3a1 1 0 0 1-1.4 1.4l-5-5a1 1 0 0 1 0-1.4l5-5a1 1 0 0 1 1.4 1.4L6.4 9H16a1 1 0 0 1 1 1Z" clipRule="evenodd" />
    </svg>
  );
}

export function CheckCircleIcon({ className }: IconProps) {
  return (
    <svg className={base(className)} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path fillRule="evenodd" d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm3.7-9.3a1 1 0 0 0-1.4-1.4L9 10.6 7.7 9.3a1 1 0 0 0-1.4 1.4l2 2a1 1 0 0 0 1.4 0l4-4Z" clipRule="evenodd" />
    </svg>
  );
}

export function ClockIcon({ className }: IconProps) {
  return (
    <svg className={base(className)} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path fillRule="evenodd" d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm1-12a1 1 0 1 0-2 0v4a1 1 0 0 0 .3.7l2.5 2.5a1 1 0 0 0 1.4-1.4L11 9.6V6Z" clipRule="evenodd" />
    </svg>
  );
}

export function ExclamationIcon({ className }: IconProps) {
  return (
    <svg className={base(className)} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path fillRule="evenodd" d="M8.3 3.2a1.9 1.9 0 0 1 3.4 0l6 11.3A1.9 1.9 0 0 1 16 17.3H4a1.9 1.9 0 0 1-1.7-2.8l6-11.3ZM10 7a1 1 0 0 0-1 1v3a1 1 0 1 0 2 0V8a1 1 0 0 0-1-1Zm0 7.5a1.1 1.1 0 1 0 0-2.200 1.1 1.1 0 0 0 0 2.2Z" clipRule="evenodd" />
    </svg>
  );
}

export function EyeIcon({ className, off = false }: IconProps & { off?: boolean }) {
  return (
    <svg className={base(className)} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      {off ? (
        <path fillRule="evenodd" d="M3.3 2.3a1 1 0 0 0-1.4 1.4l14.8 14.8a1 1 0 0 0 1.4-1.4l-2.5-2.5A9.6 9.6 0 0 0 19 10c-1.3-3.800-5-6.500-9-6.500-1.200 0-2.300.2-3.400.7L3.300 2.300ZM10 6a4 4 0 0 1 4 4c0 .5-.1.900-.3 1.300l-5-5C9.100 6.100 9.500 6 10 6ZM1 10c.7-2 1.900-3.600 3.400-4.800l2 2A4 4 0 0 0 11.800 13.600l1.500 1.500c-1 .3-2.200.5-3.300.5-4 0-7.700-2.700-9-6.500v-.1Z" clipRule="evenodd" />
      ) : (
        <path fillRule="evenodd" d="M10 4.500c-4 0-7.700 2.700-9 6.500 1.300 3.800 5 6.500 9 6.500s7.700-2.700 9-6.500c-1.300-3.800-5-6.500-9-6.500ZM10 15a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm0-2a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z" clipRule="evenodd" />
      )}
    </svg>
  );
}

export function SpinnerIcon({ className }: IconProps) {
  return (
    <svg className={`${base(className)} motion-safe:animate-spin`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" className="opacity-25" />
      <path d="M4 12a8 8 0 0 1 8-8" stroke="currentColor" strokeWidth="4" strokeLinecap="round" className="opacity-90" />
    </svg>
  );
}
