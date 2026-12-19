import type { Metadata } from "next";
import { SplitView } from "@/components/streams/SplitView";

export const metadata: Metadata = { title: "Split a payment" };

export default function Page() {
  return <SplitView />;
}
