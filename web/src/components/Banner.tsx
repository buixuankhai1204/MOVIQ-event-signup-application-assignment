import type { ReactNode } from "react";
import { CheckCircleIcon, ClockIcon, ExclamationIcon } from "./icons";

type Tone = "success" | "warning" | "error";

const TONES: Record<Tone, string> = {
  success: "bg-emerald-50 text-emerald-900 ring-emerald-600/30",
  warning: "bg-amber-50 text-amber-900 ring-amber-600/30",
  error: "bg-red-50 text-red-900 ring-red-600/30",
};

const ICON_TONES: Record<Tone, string> = {
  success: "text-emerald-600",
  warning: "text-amber-600",
  error: "text-red-600",
};

function ToneIcon({ tone }: { tone: Tone }) {
  const className = `mt-0.5 h-5 w-5 shrink-0 ${ICON_TONES[tone]}`;
  if (tone === "success") return <CheckCircleIcon className={className} />;
  if (tone === "warning") return <ClockIcon className={className} />;
  return <ExclamationIcon className={className} />;
}

interface BannerProps {
  tone: Tone;
  role?: "alert" | "status";
  children: ReactNode;
  action?: ReactNode;
}

export function Banner({ tone, role, children, action }: BannerProps) {
  return (
    <div role={role} className={`flex items-start gap-3 rounded-xl p-4 text-sm ring-1 ring-inset ${TONES[tone]}`}>
      <ToneIcon tone={tone} />
      <div className="min-w-0 flex-1">{children}</div>
      {action}
    </div>
  );
}
