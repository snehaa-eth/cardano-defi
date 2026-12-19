"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ahead/Button";
import { Modal, modalStyles as ms } from "@/components/modal/Modal";
import { acceptInvite, myInvites, type TeamInvite } from "@/lib/orgClient";
import { useStore } from "@/lib/store";
import o from "./Orgs.module.css";
import { useOrgSession } from "./useOrgSession";

/** Asked once per wallet per visit: "not now" holds until the tab is closed. */
const seenKey = (address: string) => `hf:invite-seen:${address}`;

/**
 * When the connected wallet has been added to a team it hasn't joined, say so wherever the person is in the app. The
 * team's name shows only after the wallet signs in (proves its key): before that, anyone could look an address up.
 */
export function InvitePopup() {
  const { me, network } = useStore();
  const session = useOrgSession();
  const router = useRouter();
  const [count, setCount] = useState(0);
  const [invites, setInvites] = useState<TeamInvite[] | null>(null);
  const [open, setOpen] = useState(false);
  const [joining, setJoining] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // With a wallet connected, `mine` is that wallet's key when it has signed in, else null.
  const signedIn = Boolean(me && session.mine);

  // How many invites wait for this wallet: no sign-in needed to know that much.
  useEffect(() => {
    setOpen(false);
    setInvites(null);
    if (!me || network === "mainnet") return setCount(0);
    let live = true;
    fetch(`/api/teams/invited?address=${encodeURIComponent(me)}&network=${network}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { count: 0 }))
      .then((b: { count?: number }) => {
        if (!live) return;
        const n = b.count ?? 0;
        setCount(n);
        if (n > 0 && !sessionStorage.getItem(seenKey(me))) setOpen(true);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [me, network]);

  // Signed in: which teams.
  useEffect(() => {
    if (!open || !signedIn) return;
    let live = true;
    myInvites(network).then((x) => live && setInvites(x), () => live && setInvites([]));
    return () => {
      live = false;
    };
  }, [open, signedIn, network]);

  if (!open || !me || count === 0) return null;
  const later = () => {
    sessionStorage.setItem(seenKey(me), "1");
    setOpen(false);
  };
  const join = async (id: string) => {
    setJoining(id);
    setError(null);
    try {
      await acceptInvite(id);
      window.dispatchEvent(new Event("hf:teams"));
      sessionStorage.setItem(seenKey(me), "1");
      setOpen(false);
      router.push(`/teams/${id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setJoining(null);
    }
  };

  return (
    <Modal label="Team Streams" title={count === 1 ? "You've been invited to a team" : `You've been invited to ${count} teams`} onClose={later}>
      {!signedIn ? (
        <>
          <p className={ms.note}>An admin added this wallet to a team that pays together. Sign in to see it. Your wallet signs a free message; no money moves.</p>
          {session.error && <p className={o.error}>{session.error}</p>}
          <div className={ms.actions}>
            <Button kind="outline" size="small" onClick={later}>
              Not now
            </Button>
            <Button size="small" glyph="→" busy={session.signingIn} disabled={session.signingIn} onClick={() => void session.signIn()}>
              {session.signingIn ? "Sign in your wallet…" : "Sign in to see it"}
            </Button>
          </div>
        </>
      ) : invites === null ? (
        <p className={ms.note}>Reading your invites…</p>
      ) : (
        <>
          {invites.map((inv) => (
            <section key={inv.orgId} className={o.inviteCard}>
              <span>
                <b>{inv.name}</b>
                <br />
                {inv.invitedBy ? `${inv.invitedBy} added you` : "You were added"} · {inv.threshold} of {inv.admins} approve each payment
              </span>
              <Button glyph="→" busy={joining === inv.orgId} disabled={joining !== null} onClick={() => void join(inv.orgId)}>
                Join
              </Button>
            </section>
          ))}
          {invites.length === 0 && <p className={ms.note}>No open invites for this wallet any more.</p>}
          {error && <p className={o.error}>{error}</p>}
          <div className={ms.actions}>
            <Button kind="outline" size="small" onClick={later}>
              Later
            </Button>
          </div>
        </>
      )}
    </Modal>
  );
}
