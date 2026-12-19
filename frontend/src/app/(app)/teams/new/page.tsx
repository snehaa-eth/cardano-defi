import type { Metadata } from "next";
import { NewOrgView } from "@/components/orgs/NewOrgView";

export const metadata: Metadata = { title: "New team" };

export default function Page() {
  return <NewOrgView />;
}
