import type { Metadata } from "next";
import { RequestView } from "@/components/team/RequestView";

export const metadata: Metadata = { title: "Approval request", robots: { index: false } };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <RequestView id={(await params).id} />;
}
