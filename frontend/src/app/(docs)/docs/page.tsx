import type { Metadata } from "next";
import { DocsView } from "@/components/docs/DocsView";

export const metadata: Metadata = {
  title: "SDK docs",
  description: "Build per-second token streams into any Cardano app with the Hyperfluid TypeScript SDK.",
};

export default function Page() {
  return <DocsView />;
}
