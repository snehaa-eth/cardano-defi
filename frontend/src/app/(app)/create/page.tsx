import type { Metadata } from "next";
import { Suspense } from "react";
import { CreateView } from "@/components/streams/CreateView";

export const metadata: Metadata = { title: "Create stream" };

/** Suspense, because the form reads ?template=… from the URL. */
export default function Page() {
  return (
    <Suspense fallback={null}>
      <CreateView />
    </Suspense>
  );
}
