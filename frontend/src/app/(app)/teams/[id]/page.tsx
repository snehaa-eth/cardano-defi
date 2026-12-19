import type { Metadata } from "next";
import { OrgWorkspace } from "@/components/orgs/OrgWorkspace";

export const metadata: Metadata = { title: "Team" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <OrgWorkspace id={decodeURIComponent(id)} />;
}
