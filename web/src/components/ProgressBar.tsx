interface ProgressBarProps {
  value: number;
  max: number;
  label: string;
}

export function ProgressBar({ value, max, label }: ProgressBarProps) {
  const percent = max > 0 ? Math.min(100, Math.max(0, Math.round((value / max) * 100))) : 0;
  const tone = percent === 0 ? "fill-red-500" : percent <= 20 ? "fill-amber-500" : "fill-indigo-600";
  return (
    <svg
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200"
      preserveAspectRatio="none"
      viewBox="0 0 100 10"
    >
      <rect x="0" y="0" height="10" width={percent} className={tone} />
    </svg>
  );
}
