import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DocsView } from "@/components/docs/DocsView";

export const metadata: Metadata = {
  title: "SDK docs",
  description: "Build per-second token streams into any Cardano app with the Hyperfluid TypeScript SDK.",
};

/** The SDK docs are hidden for now: /docs answers 404. Set to true (and restore the landing link) to show them. */
const SHOW_DOCS = false;

export default function Page() {
  if (!SHOW_DOCS) notFound();
  return <DocsView />;
}
