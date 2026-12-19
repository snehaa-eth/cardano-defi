import type { Metadata } from "next";
import { JoinView } from "@/components/orgs/JoinView";

export const metadata: Metadata = { title: "Join a team", robots: { index: false } };

export default async function Page({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const { token } = await searchParams;
  return <JoinView token={typeof token === "string" ? token : ""} />;
}
