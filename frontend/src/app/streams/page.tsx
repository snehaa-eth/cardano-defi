import type { Metadata } from "next";
import { StreamsView } from "@/components/streams/StreamsView";

export const metadata: Metadata = { title: "My streams" };

export default function Page() {
  return <StreamsView />;
}
