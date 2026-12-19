"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { myInvites, waitingForMe } from "@/lib/orgClient";
import { useStore } from "@/lib/store";

type Waiting = Awaited<ReturnType<typeof waitingForMe>>;

/**
 * Proposals waiting for one of your signatures, for the badge on Team Streams. Read when the page changes and every
 * minute; empty when no wallet is signed in to Team Streams or the database is off, so it never gets in the way.
 */
export function useNeedsYou(): Waiting {
  const { network, me } = useStore();
  const pathname = usePathname();
  const [list, setList] = useState<Waiting>([]);
  useEffect(() => {
    setList([]);
    if (network === "mainnet" || !me) return;
    let live = true;
    // Proposals to sign, and teams to join: both wait for this person.
    const read = () =>
      Promise.all([waitingForMe(network).catch(() => []), myInvites(network).catch(() => [])]).then(
        ([w, inv]) => live && setList([...w, ...inv.map((i) => ({ orgId: i.orgId, orgName: i.name, proposalId: "" }))]),
      );
    window.addEventListener("hf:teams", read);
    read();
    const t = setInterval(read, 60_000);
    return () => {
      live = false;
      clearInterval(t);
      window.removeEventListener("hf:teams", read);
    };
  }, [network, pathname, me]);
  return list;
}
