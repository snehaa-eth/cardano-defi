"use client";

import Link from "next/link";
import { useEffect, useState, type CSSProperties } from "react";
import h from "@/components/dashboard/Hero.module.css";
import { Water } from "@/components/motion/Water";
import { Button } from "@/components/ahead/Button";
import r from "@/components/region/Region.module.css";
import { Empty, Notice } from "@/components/region/Region";
import c from "@/components/streams/Create.module.css";
import { shortAddress } from "@/lib/format";
import { NETWORKS } from "@/lib/networks";
import { myOrgs, type OrgView } from "@/lib/orgClient";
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

  useEffect(() => {
    if (!session.keys?.length) return;
    let live = true;
    myOrgs(network)
      .then((x) => live && setOrgs(x))
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, [network, session.keys]);

  return (
    <main className={`${r.page} ${c.page}`}>
      <TeamsBanner />

      {network === "mainnet" ? null : session.keys === undefined ? null : !session.mine ? (
        <SignInCard session={session} why="Teams are tied to admin keys, so the app needs to know which key is yours." />
      ) : (
        <>
          <p className={o.muted}>
            Signed in as {shortAddress(session.mine.address)}
            {session.keys && session.keys.length > 1 ? ` and ${session.keys.length - 1} other key${session.keys.length > 2 ? "s" : ""}` : ""} ·{" "}
            <button type="button" className={o.tab} onClick={() => void session.signOut()}>
              Sign out
            </button>
          </p>
          {error && <p className={o.error}>{error}</p>}
          {orgs?.length === 0 && (
            <Empty action={<Link href="/teams/new">Create one →</Link>}>
              No teams on {NETWORKS[network].label} yet. Create one, or open an invite link an admin sent you.
            </Empty>
          )}
          {orgs && orgs.length > 0 && (
            <div className={o.list}>
              {orgs.map((org) => (
                <Link key={org.id} href={`/teams/${org.id}`} className={o.orgCard}>
                  <span className={o.logoRow}>
                    <TeamLogo name={org.name} logo={org.logo} />
                    <span className={o.orgName}>{org.name}</span>
                  </span>
                  {org.description && <span className={o.orgDesc}>{org.description}</span>}
                  <span className={o.chip}>
                    {org.threshold} of {org.admins.length} admins sign
                  </span>
                  <span className={o.mono}>{shortAddress(org.address)}</span>
                  <span className={o.muted}>
                    {org.admins.filter((a) => a.joined).length} of {org.admins.length} admins joined
                  </span>
                </Link>
              ))}
            </div>
          )}
        </>
      )}
    </main>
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
            <h1 className={o.figure}>Pay people via Multisig.</h1>
            <p className={h.note}>A shared treasury that streams payments. Money moves only when enough of you approve.</p>
          </>
        ) : (
          <h1 className={o.figure}>Team Streams are on the test networks for now.</h1>
        )}
      </div>
      <Water level={BANNER_LEVEL} />
      {testnet && (
        <div className={h.surface}>
          {me ? (
            <Link href="/teams/new" className={h.claim}>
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
