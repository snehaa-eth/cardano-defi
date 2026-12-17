"use client";

import { useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import { myTeams, teamApi, type RequestRecord } from "@/lib/teams";
import { useMyKey } from "./useTeam";

export interface Waiting {
  team: string;
  request: RequestRecord;
}

/** Requests in this person's teams that still need their approval. A hint from the server, without reading the chain. */
export function useNeedsYou(): Waiting[] {
  const { network } = useStore();
  const key = useMyKey();
  const [list, setList] = useState<Waiting[]>([]);
  useEffect(() => {
    if (!key) return setList([]);
    let on = true;
    const look = async () => {
      if (document.visibilityState === "hidden") return;
      const views = await Promise.all(myTeams().filter((t) => t.network === network).map((t) => teamApi.get(t.id).catch(() => null)));
      if (!on) return;
      const now = Date.now();
      setList(
        views.flatMap((v) =>
          v && v.team.members.some((m) => m.keyHash === key)
            ? v.requests
                .filter((x) => !x.closed && now < x.deadline && x.signed.length < (v.team.required ?? 0) && !x.signed.includes(key) && !x.declined.includes(key))
                .map((request) => ({ team: v.team.name, request }))
            : [],
        ),
      );
    };
    void look();
    const t = setInterval(look, 30_000);
    window.addEventListener("hf:teams", look);
    return () => {
      on = false;
      clearInterval(t);
      window.removeEventListener("hf:teams", look);
    };
  }, [key, network]);
  return list;
}
