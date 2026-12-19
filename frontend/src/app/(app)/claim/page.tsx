import type { Metadata } from "next";
import { ClaimView } from "@/components/claim/ClaimView";

export const metadata: Metadata = { title: "Withdraw" };

/** The recipient's claim page: everything withdrawable now, one button. */
export default function Page() {
  return <ClaimView />;
}
