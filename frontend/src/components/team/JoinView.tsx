"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ahead/Button";
import btn from "@/components/ahead/Button.module.css";
import h from "@/components/dashboard/Hero.module.css";
import { Loading } from "@/components/region/Region";
import { NETWORKS } from "@/lib/networks";
import { useStore } from "@/lib/store";
import { remember, teamApi, type TeamRecord } from "@/lib/teams";
import { KNOWN_WALLETS } from "@/lib/wallet";
import { Faces, Field, Problem, ShareButton, TeamTank } from "./bits";
import s from "./Team.module.css";
import { useMyKey } from "./useTeam";

/** No wallet in this browser, on a phone: the link has to move to where the wallet is. */
export function usePhoneWithoutWallet(): boolean {
  const [yes, setYes] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setYes(window.matchMedia("(pointer: coarse)").matches && !("cardano" in window)), 1200);
    return () => clearTimeout(t);
  }, []);
  return yes;
}

/** The invite link: your name, joined. */
export function JoinView({ id }: { id: string }) {
  const { me, walletNetwork, openWallet } = useStore();
  const myKey = useMyKey();
  const phone = usePhoneWithoutWallet();
  const [team, setTeam] = useState<TeamRecord | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    teamApi.get(id).then((v) => setTeam(v.team), (e: Error) => setError(e.message));
  }, [id]);

  if (!team) return error ? <Problem>{error}</Problem> : <Loading heights={[260, 220]} />;
  const inTeam = myKey !== null && team.members.some((m) => m.keyHash === myKey);
  const host = team.members[0]!.name;

  const join = async () => {
    setBusy(true);
    setError(null);
    try {
      if (walletNetwork && walletNetwork !== team.network) throw new Error(`Switch your wallet to ${NETWORKS[team.network].label} first.`);
      const r = await teamApi.join(id, { name, address: me! });
      remember({ id, network: team.network, name: team.name }, { keyHash: r.team.members.at(-1)!.keyHash, secret: r.secret });
      setTeam(r.team);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <TeamTank compact level={inTeam ? 1 : 0.2} kicker={inTeam ? team.name : `${host} invited you`}>
        <h1 className={s.figure}>{inTeam ? "You're in" : `Join ${team.name}`}</h1>
        <p className={h.note}>{inTeam ? "We'll need you when your team pays someone." : "Approve payments together."}</p>
        <span style={{ "--ring": "#0f0f0f" } as React.CSSProperties}>
          <Faces members={team.members} />
        </span>
      </TeamTank>
      <section className={s.act}>
        {error && <Problem>{error}</Problem>}
        {inTeam ? (
          <Link href={`/team/${id}`} className={`${btn.button} ${s.go}`} onClick={() => remember({ id, network: team.network, name: team.name })}>
            Open {team.name}
          </Link>
        ) : team.required !== null ? (
          <p>This team is complete, so nobody new can join.</p>
        ) : me ? (
          <form
            className={s.form}
            onSubmit={(e) => {
              e.preventDefault();
              void join();
            }}
          >
            <Field label="Your name">
              <input className={s.input} value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoFocus />
            </Field>
            <Button type="submit" className={s.go} busy={busy} disabled={!name.trim()}>
              Join
            </Button>
          </form>
        ) : phone ? (
          <>
            <p>Open this in your wallet app&apos;s browser, or on a computer.</p>
            <ShareButton className={s.go} path={`/join/${id}`} text={`Join ${team.name}`} />
          </>
        ) : (
          <Button className={s.go} onClick={openWallet}>
            Connect wallet
          </Button>
        )}
        {!inTeam && team.required === null && (
          <p className={s.quiet}>
            Free. Your own money stays yours.
            {!me && (
              <>
                {" "}
                No wallet? Get{" "}
                <a href={KNOWN_WALLETS[0].url} target="_blank" rel="noreferrer">
                  {KNOWN_WALLETS[0].name}
                </a>{" "}
                or{" "}
                <a href={KNOWN_WALLETS[1].url} target="_blank" rel="noreferrer">
                  {KNOWN_WALLETS[1].name}
                </a>
                .
              </>
            )}
          </p>
        )}
      </section>
    </>
  );
}
