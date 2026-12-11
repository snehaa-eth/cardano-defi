import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminView } from "@/components/admin/AdminView";

export const metadata: Metadata = { title: "Admin" };

/** Screen 8: admin. Suspense, because the screen reads ?stream=…&action=… from the URL. */
export default function Page() {
  return (
    <Suspense fallback={null}>
      <AdminView />
    </Suspense>
  );
}
