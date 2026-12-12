import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./landing.css";

export const metadata: Metadata = {
  title: { absolute: "Hyperfluid: stream stablecoins by the second on Cardano" },
  alternates: { canonical: "/" },
  description:
    "Per-second stablecoin streams on Cardano for payroll, vesting and grants. Each stream is an NFT: whoever holds it withdraws.",
};

/** The landing page's frame: Accord's landing styles (see NOTICE.md), without the app's navbar. */
export default function LandingLayout({ children }: { children: ReactNode }) {
  return children;
}
