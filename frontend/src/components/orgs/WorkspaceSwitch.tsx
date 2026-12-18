"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { myOrgs, type OrgView } from "@/lib/orgClient";
import { useStore } from "@/lib/store";
import o from "./Orgs.module.css";
import { useOrgSession } from "./useOrgSession";

/**
 * Personal | each team: which treasury the app acts for. Personal is the connected wallet (every page but
 * /orgs); a team opens its workspace, where every action becomes a proposal. Shown once the browser has
 * signed in to orgs and is an admin of at least one on this network.
 */
export function WorkspaceSwitch() {
  const pathname = usePathname();
  const router = useRouter();
  const { network } = useStore();
  const session = useOrgSession();
  const [orgs, setOrgs] = useState<OrgView[]>([]);

  useEffect(() => {
    if (!session.keys?.length) return setOrgs([]);
    let live = true;
    myOrgs(network)
      .then((x) => live && setOrgs(x))
      .catch(() => live && setOrgs([]));
    return () => {
      live = false;
    };
  }, [network, session.keys]);

  if (orgs.length === 0) return null;
  const current = /^\/orgs\/([^/]+)$/.exec(pathname)?.[1];
  const value = current && orgs.some((x) => x.id === current) ? current : "personal";
  return (
    <select
      className={o.switch}
      aria-label="Workspace"
      value={value}
      onChange={(e) => router.push(e.target.value === "personal" ? "/dashboard" : `/teams/${e.target.value}`)}
    >
      <option value="personal">Personal</option>
      {orgs.map((x) => (
        <option key={x.id} value={x.id}>
          {x.name} · {x.threshold}/{x.admins.length}
        </option>
      ))}
    </select>
  );
}
