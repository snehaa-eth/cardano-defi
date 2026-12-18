import type { Metadata } from "next";
import { OrgsView } from "@/components/orgs/OrgsView";

export const metadata: Metadata = { title: "Team Streams" };

export default function Page() {
  return <OrgsView />;
}
