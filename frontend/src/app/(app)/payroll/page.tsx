import type { Metadata } from "next";
import { PayrollView } from "@/components/streams/PayrollView";

export const metadata: Metadata = { title: "Batch payroll" };

export default function Page() {
  return <PayrollView />;
}
