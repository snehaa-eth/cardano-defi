import type { Metadata } from "next";
import { StreamsView } from "@/components/streams/StreamsView";

export const metadata: Metadata = { title: "My streams" };

/** /streams, as a list (default) or ?view=calendar (where /calendar redirects). */
export default async function Page({ searchParams }: { searchParams: Promise<{ view?: string | string[] }> }) {
  const { view } = await searchParams;
  return <StreamsView view={view === "calendar" ? "calendar" : "list"} />;
}
