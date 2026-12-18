import { Banner } from "../components/Banner";
import type { SignUpResult } from "./EventPageApi";

export function SignUpResultMessage({ result }: { result: SignUpResult }) {
  if (result.status === "confirmed") {
    return (
      <Banner tone="success" role="status">
        <p className="font-semibold">You&apos;re confirmed</p>
      </Banner>
    );
  }
  const text = `You joined the waitlist at position ${String(result.position)}. The Waitlist below shows the current order.`;
  return (
    <Banner tone="warning" role="status">
      <p className="font-semibold">{text}</p>
    </Banner>
  );
}
