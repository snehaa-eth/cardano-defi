import type { Metadata } from "next";
import { CreateView } from "@/components/streams/CreateView";

export const metadata: Metadata = { title: "Create stream" };

export default function Page() {
  return <CreateView />;
}
