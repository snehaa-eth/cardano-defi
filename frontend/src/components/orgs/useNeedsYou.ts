"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { waitingForMe } from "@/lib/orgClient";
import { useStore } from "@/lib/store";

type Waiting = Awaited<ReturnType<typeof waitingForMe>>;

/**
 * Proposals waiting for one of your signatures, for the badge on Team Streams. Read when the page changes and every
 * minute; empty when no wallet is signed in to Team Streams or the database is off, so it never gets in the way.
 */
export function useNeedsYou(): Waiting {
  const { network } = useStore();
  const pathname = usePathname();
  const [list, setList] = useState<Waiting>([]);
  useEffect(() => {
    if (network === "mainnet") return setList([]);
    let live = true;
    const read = () => waitingForMe(network).then((w) => live && setList(w), () => live && setList([]));
    read();
    const t = setInterval(read, 60_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [network, pathname]);
  return list;
}
