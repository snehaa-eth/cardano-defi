import type { Metadata } from "next";
import { DocsView } from "@/components/docs/DocsView";

export const metadata: Metadata = {
  title: "SDK docs",
  description: "Build per-second token streams into any Cardano app with the Hyperfluid TypeScript SDK.",
  // The same docs as plain text, for agents (scripts/build-llms.mjs).
  alternates: { types: { "text/plain": "/llms-full.txt" } },
};

export default function Page() {
  return <DocsView />;
}
