"use client";

import { useEffect } from "react";
import { notify } from "@/lib/notify";

/**
 * Show an error state as a bottom-right toast instead of a banner in the page: each new message once, then cleared,
 * so the same error raised again shows again.
 */
export function ErrorToast({ error, clear, title }: { error: string | null; clear?: () => void; title?: string }) {
  useEffect(() => {
    if (!error) return;
    notify("error", error, title);
    clear?.();
  }, [error, clear, title]);
  return null;
}
