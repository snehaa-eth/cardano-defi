"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type CSSProperties } from "react";
import h from "@/components/dashboard/Hero.module.css";
import { Water } from "@/components/motion/Water";
import { Button } from "@/components/ahead/Button";
import r from "@/components/region/Region.module.css";
import { Notice } from "@/components/region/Region";
import { useCountUp } from "@/components/motion/hooks";
import { tokens } from "@/components/motion/Ticker";
import { TOKEN_INFO, type Token } from "@/lib/tokens";
import { treasuryBalances } from "./NewStreamForm";
import { useNeedsYou } from "./useNeedsYou";
import c from "@/components/streams/Create.module.css";
import { shortAddress } from "@/lib/format";
import { NETWORKS } from "@/lib/networks";
import { acceptInvite, myInvites, myOrgs, type OrgView, type TeamInvite } from "@/lib/orgClient";
import { useStore } from "@/lib/store";
import o from "./Orgs.module.css";
import { TeamLogo } from "./TeamDetails";
import { useOrgSession, type OrgSession } from "./useOrgSession";

/** The sign-in card every org page shows until the connected wallet's key is proven. */
export function SignInCard({ session, why }: { session: OrgSession; why: string }) {
  const { wallet, openWallet } = useStore();
  if (session.off) return <Notice>Teams need the app's database, which isn't set up here ({session.off}).</Notice>;
  return (
    <section className={c.card}>
      <div className={c.cardHead}>
        <h2 className={c.cardTitle}>Sign in with your wallet</h2>
        <span className={c.cardMeta}>Free · no transaction</span>
      </div>
      <p className={o.muted}>
        {why} Your wallet signs a one-time message to prove it holds the key; nothing is sent to the chain and no funds move.
      </p>
      {session.error && <p className={o.error}>{session.error}</p>}
      {!wallet ? (
        <Button onClick={openWallet}>Connect wallet</Button>
      ) : (
        <Button glyph="→" busy={session.signingIn} disabled={session.signingIn} onClick={() => void session.signIn()}>
          {session.signingIn ? "Sign the message in your wallet…" : "Sign in"}
        </Button>
      )}
    </section>
  );
}

/**
 * Teams: M-of-N multisig treasuries. Each is a native script address whose funds move only with M of its N
 * admins' signatures; every action (a stream, a split, a pause, a cancel, a withdraw) is a proposal the admins sign
 * in turn. This page lists the orgs the signed-in keys are admins of, on the app's network.
 */
export function OrgsView() {
  const { network } = useStore();
  const session = useOrgSession();
  const [orgs, setOrgs] = useState<OrgView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [invites, setInvites] = useState<TeamInvite[]>([]);
  const [joining, setJoining] = useState<string | null>(null);
  const router = useRouter();
  useEffect(() => {
    if (!session.keys?.length) return setInvites([]);
    let live = true;
    myInvites(network).then((x) => live && setInvites(x), () => live && setInvites([]));
    return () => {
      live = false;
    };
  }, [network, session.keys]);
  const join = async (id: string) => {
    setJoining(id);
    setError(null);
    try {
      await acceptInvite(id);
      window.dispatchEvent(new Event("hf:teams"));
      router.push(`/teams/${id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setJoining(null);
    }
  };

  useEffect(() => {
    if (!session.keys?.length) return;
    let live = true;
    // The connected wallet's teams only: another wallet signed in earlier in this browser keeps its own list.
    const key = session.mine?.keyHash;
    myOrgs(network)
      .then((x) => live && setOrgs(key ? x.filter((o) => o.admins.some((a) => a.keyHash === key)) : x))
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, [network, session.keys, session.mine?.keyHash]);

  const needs = useNeedsYou();
  const hasTeams = Boolean(orgs && orgs.length > 0);
  const signedIn = network !== "mainnet" && session.keys !== undefined && Boolean(session.mine);

  return (
    <main className={`${r.page} ${c.page}`}>
      {hasTeams && signedIn ? (
        <header className={o.listHead}>
          <div>
            <h1 className={`${c.h1} ah-display`}>Teams</h1>
            <p className={o.muted}>
              {NETWORKS[network].label} · signed in as {shortAddress(session.mine!.address)} ·{" "}
              <button type="button" className={o.textBtn} onClick={() => void session.signOut()}>
                Sign out
              </button>
            </p>
          </div>
          <Link href="/teams/new" className={o.newTeam}>
            <span aria-hidden="true">+</span> New team
          </Link>
        </header>
      ) : (
        <TeamsBanner />
      )}

      {network === "mainnet" ? null : session.keys === undefined ? (
        <div className={o.list} aria-label="Reading your teams">
          <span className={o.cardSkeleton} />
          <span className={o.cardSkeleton} />
        </div>
      ) : !session.mine ? (
        <SignInCard session={session} why="Teams are tied to admin keys, so the app needs to know which key is yours." />
      ) : (
        <>
          {error && <p className={o.error}>{error}</p>}
          {invites.map((inv) => (
            <section key={inv.orgId} className={o.inviteCard} aria-label={`Invite to ${inv.name}`}>
              <span>
                <span className={o.kickerDark}>Invited</span>
                <br />
                <b>{inv.name}</b>
                <br />
                {inv.invitedBy ? `${inv.invitedBy} added you` : "You were added"} · {inv.threshold} of {inv.admins} approve each payment
              </span>
              <Button glyph="→" busy={joining === inv.orgId} disabled={joining !== null} onClick={() => void join(inv.orgId)}>
                Join
              </Button>
            </section>
          ))}
          {orgs === null && (
            <div className={o.list} aria-label="Reading your teams">
              <span className={o.cardSkeleton} />
              <span className={o.cardSkeleton} />
            </div>
          )}
          {orgs?.length === 0 && invites.length === 0 && (
            <section className={o.caught}>
              <span>No teams on {NETWORKS[network].label} yet. Make one, or open the invite link an admin sent you.</span>
              <Link href="/teams/new" className={o.newTeam}>
                <span aria-hidden="true">+</span> Create a team
              </Link>
            </section>
          )}
          {hasTeams && (
            <div className={o.list}>
              {orgs!.map((org, i) => (
                <TeamCard key={org.id} org={org} index={i} waiting={needs.filter((n) => n.orgId === org.id && n.proposalId).length} />
              ))}
              <Link href="/teams/new" className={o.addCard}>
                <span className={o.addPlus} aria-hidden="true">
                  +
                </span>
                New team
              </Link>
            </div>
          )}
        </>
      )}
    </main>
  );
}

/** What a team's treasury holds in stablecoins (null while it is read), through the chain proxy. */
function useStableBalance(org: OrgView): bigint | null {
  const [v, setV] = useState<bigint | null>(null);
  useEffect(() => {
    let live = true;
    fetch(`/api/chain/${org.network}/addresses/${org.address}`, { cache: "no-store" })
      .then(async (res) => (res.status === 404 ? { amount: [] } : res.ok ? ((await res.json()) as { amount?: { unit: string; quantity: string }[] }) : null))
      .then((body) => {
        if (!live || !body) return;
        const list = (body.amount ?? []).map((a) => [a.unit, BigInt(a.quantity)] as [string, bigint]);
        const held = treasuryBalances(list, org.network);
        setV(held ? (Object.entries(held) as [Token, bigint][]).filter(([t]) => TOKEN_INFO[t].stable).reduce((t, [, q]) => t + q, 0n) : 0n);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [org.address, org.network]);
  return v;
}

/** A team as a small tank: its name, what it holds, its admins as faces, and how many proposals wait for you. */
function TeamCard({ org, index, waiting }: { org: OrgView; index: number; waiting: number }) {
  const stable = useStableBalance(org);
  const shown = useCountUp(stable === null ? 0 : tokens(stable), 900);
  const joined = org.admins.filter((a) => a.joined).length;
  return (
    <Link href={`/teams/${org.id}`} className={`${h.tank} ${o.miniTank}`} style={{ "--i": index } as CSSProperties} aria-label={`${org.name}: ${waiting ? `${waiting} waiting for you` : "nothing waiting"}`}>
      <span className={o.miniText}>
        <span className={o.miniTop}>
          <TeamLogo name={org.name} logo={org.logo} size={36} />
          <span className={o.miniName}>{org.name}</span>
          <span className={o.miniM}>
            {org.threshold}/{org.admins.length}
          </span>
        </span>
        <span className={`${o.miniFigure} ah-display`}>{stable === null ? "···" : `$${shown.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}</span>
        <span className={o.miniFoot}>
          <span className={o.tankFaces}>
            {org.admins.map((a, i) => (
              <span key={a.keyHash} className={`${o.tankFace} ${a.joined ? o.tankFaceOn : ""}`} style={{ "--i": i } as CSSProperties}>
                {(a.label || "·").slice(0, 1).toUpperCase()}
              </span>
            ))}
          </span>
          <span className={waiting ? o.miniWait : o.miniCalm}>
            {org.movedTo ? "Moved" : waiting ? `● ${waiting} need${waiting === 1 ? "s" : ""} you` : joined < org.admins.length ? `${org.admins.length - joined} invited` : "All caught up"}
          </span>
        </span>
      </span>
      <Water level={9} bubbles={false} />
    </Link>
  );
}

/** The water level of the banner, as a share of its height. */
const BANNER_LEVEL = 27;

/**
 * The tank at the top of Team Streams (Sneha's Teams banner): what a team is for, and the way in. Mainnet runs v1 of
 * the contract, which has no treasury senders, so there it says so instead.
 */
function TeamsBanner() {
  const { network, me, openWallet } = useStore();
  const testnet = network !== "mainnet";
  return (
    <section className={`${h.tank} ${h.personal} ${o.banner}`} style={{ "--level": `${BANNER_LEVEL}%` } as CSSProperties}>
      <div className={h.text}>
        <span className={h.kicker} data-k="">
          Team Streams · Cardano {NETWORKS[network].label}
        </span>
        {testnet ? (
          <>
            <h1 className={o.figure}>Pay people as a team.</h1>
            <p className={h.note}>A shared wallet that streams payments. Money moves only when enough of you approve.</p>
          </>
        ) : (
          <h1 className={o.figure}>Team Streams are on the test networks for now.</h1>
        )}
      </div>
      <Water level={BANNER_LEVEL} />
      {testnet && (
        <div className={h.surface}>
          {me ? (
            <Link href="/teams/new" className={`${h.claim} ${o.floatBtn}`}>
              New team
              <span className={h.claimArrow} aria-hidden="true">
                <span className="ah-glyph">→</span>
              </span>
            </Link>
          ) : (
            <button type="button" className={`${h.claim} ${o.floatBtn}`} onClick={openWallet}>
              Connect wallet
              <span className={h.claimArrow} aria-hidden="true">
                <span className="ah-glyph">→</span>
              </span>
            </button>
          )}
        </div>
      )}
    </section>
  );
}
