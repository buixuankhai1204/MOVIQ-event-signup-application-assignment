import { useId, type ReactElement, type ReactNode } from "react";

export const INPUT_CLASS =
  "block min-h-11 w-full rounded-lg border-0 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm ring-1 ring-inset ring-slate-300 placeholder:text-slate-500 focus:ring-2 focus:ring-inset focus:ring-indigo-600 focus-visible:outline-none aria-invalid:ring-red-500";

interface FieldProps {
  label: string;
  hint?: string;
  error?: string;
  children: (props: { id: string; describedBy: string | undefined; invalid: boolean }) => ReactElement;
  trailing?: ReactNode;
}

export function Field({ label, hint, error, children, trailing }: FieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const ids = [hint !== undefined ? hintId : null, error !== undefined ? errorId : null].filter(
    (value): value is string => value !== null,
  );
  const describedBy = ids.length > 0 ? ids.join(" ") : undefined;
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-slate-800">
        {label}
      </label>
      <div className="relative">
        {children({ id, describedBy, invalid: error !== undefined })}
        {trailing}
      </div>
      {hint !== undefined && (
        <p id={hintId} className="mt-1.5 text-sm text-slate-600">
          {hint}
        </p>
      )}
      {error !== undefined && (
        <p id={errorId} className="mt-1.5 text-sm font-medium text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
