import type { SignUpResult } from "./EventPageApi";

export function SignUpResultMessage({ result }: { result: SignUpResult }) {
  if (result.status === "confirmed") return <p className="success">You&apos;re confirmed</p>;
  return <p className="success">You&apos;re on the waitlist, position {result.position}</p>;
}
