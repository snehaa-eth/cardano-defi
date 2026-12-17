import type { Metadata } from "next";
import { JoinView } from "@/components/team/JoinView";

export const metadata: Metadata = { title: "Join a team", robots: { index: false } };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <JoinView id={(await params).id} />;
}
