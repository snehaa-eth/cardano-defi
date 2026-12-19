"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { myOrgs, type OrgView } from "@/lib/orgClient";
import { useStore } from "@/lib/store";
import o from "./Orgs.module.css";
import { TeamLogo } from "./TeamDetails";
import { useOrgSession } from "./useOrgSession";

/**
 * Who the app is acting as: "You" (the connected wallet, on every page but a team's) or the team whose page is open,
 * where every action becomes a proposal. A pill with the avatar and the name, opening a short menu of "You" and the
 * wallet's teams. Shown only once the wallet has signed in to Team Streams and is an admin of a team on this network;
 * on phones it is the avatar alone.
 */
export function WorkspaceSwitch() {
  const pathname = usePathname();
  const router = useRouter();
  const { network, me } = useStore();
  const session = useOrgSession();
  const [orgs, setOrgs] = useState<OrgView[]>([]);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const key = session.mine?.keyHash;

  useEffect(() => {
    if (!session.keys?.length || !me || network === "mainnet") return setOrgs([]);
    let live = true;
    myOrgs(network)
      // The connected wallet's teams only (another wallet signed in earlier in this browser keeps its own).
      .then((x) => live && setOrgs(key ? x.filter((t) => !t.movedTo && t.admins.some((a) => a.keyHash === key)) : []))
      .catch(() => live && setOrgs([]));
    return () => {
      live = false;
    };
  }, [network, session.keys, key, me]);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  useEffect(() => setOpen(false), [pathname]);

  if (orgs.length === 0) return null;
  const currentId = /^\/teams\/([^/]+)$/.exec(pathname)?.[1];
  const current = orgs.find((x) => x.id === currentId) ?? null;
  const go = (href: string) => {
    setOpen(false);
    router.push(href);
  };

  return (
    <div className={o.switchWrap} ref={box}>
      <button
        type="button"
        className={o.switch}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={current ? `Acting as the team ${current.name}. Switch` : "Acting as you. Switch to a team"}
        onClick={() => setOpen((x) => !x)}
      >
        {current ? <TeamLogo name={current.name} logo={current.logo} size={28} /> : <span className={o.switchYou} aria-hidden="true">You</span>}
        <span className={o.switchName}>{current ? current.name : "You"}</span>
        <svg className={o.switchCaret} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && (
        <div className={o.switchMenu} role="menu" aria-label="Act as">
          <span className={o.switchHead}>Act as</span>
          <button type="button" role="menuitemradio" aria-checked={!current} className={o.switchItem} onClick={() => go("/dashboard")}>
            <span className={o.switchYou} aria-hidden="true">You</span>
            <span className={o.switchText}>
              <b>You</b>
              <span>Your own wallet</span>
            </span>
            {!current && <span className={o.switchTick} aria-hidden="true">✓</span>}
          </button>
          {orgs.map((t) => (
            <button key={t.id} type="button" role="menuitemradio" aria-checked={current?.id === t.id} className={o.switchItem} onClick={() => go(`/teams/${t.id}`)}>
              <TeamLogo name={t.name} logo={t.logo} size={32} />
              <span className={o.switchText}>
                <b>{t.name}</b>
                <span>
                  Team · {t.threshold} of {t.admins.length} approve
                </span>
              </span>
              {current?.id === t.id && <span className={o.switchTick} aria-hidden="true">✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
