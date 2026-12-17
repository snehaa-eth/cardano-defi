import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { WalletTest } from "@/components/team/WalletTest";

export const metadata: Metadata = { title: "Team wallet test", robots: { index: false } };

/** A tool for us, not a product page: off on the live site. */
export default function Page() {
  if (process.env.VERCEL_ENV === "production") notFound();
  return <WalletTest />;
}
