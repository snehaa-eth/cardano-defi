import type { Metadata } from "next";
import { OrgsView } from "@/components/orgs/OrgsView";

export const metadata: Metadata = { title: "Teams" };

export default function Page() {
  return <OrgsView />;
}
