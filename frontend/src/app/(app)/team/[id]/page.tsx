import type { Metadata } from "next";
import { TeamView } from "@/components/team/TeamView";

export const metadata: Metadata = { title: "Team", robots: { index: false } };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <TeamView id={(await params).id} />;
}
