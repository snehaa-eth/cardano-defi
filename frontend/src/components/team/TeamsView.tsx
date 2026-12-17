"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type CSSProperties } from "react";
import { Button } from "@/components/ahead/Button";
import h from "@/components/dashboard/Hero.module.css";
import { Modal } from "@/components/modal/Modal";
import r from "@/components/region/Region.module.css";
import { useStore } from "@/lib/store";
import { myTeams, remember, teamApi, type MyTeam, type TeamRecord } from "@/lib/teams";
import { Faces, Field, Problem, TeamTank } from "./bits";
import s from "./Team.module.css";
import { useNeedsYou } from "./useNeedsYou";

const TILES = ["#dcebfc", "#ffcadc", "#c8ebcf", "#ffd0c9"];

/** My teams. With one team there is nothing to choose, so it opens. */
export function TeamsView() {
  const { network, me, openWallet } = useStore();
  const router = useRouter();
  const waiting = useNeedsYou();
  const [teams, setTeams] = useState<MyTeam[] | null>(null);
  const [full, setFull] = useState<Record<string, TeamRecord>>({});
  const [making, setMaking] = useState(false);
  useEffect(() => {
    const read = () => {
      const here = myTeams().filter((t) => t.network === network);
      if (here.length === 1 && !window.location.search.includes("all")) return router.replace(`/team/${here[0]!.id}`);
      setTeams(here);
      for (const t of here) void teamApi.get(t.id).then((v) => setFull((f) => ({ ...f, [t.id]: v.team })), () => undefined);
    };
    read();
    window.addEventListener("hf:teams", read);
    return () => window.removeEventListener("hf:teams", read);
  }, [network, router]);

  const start = () => (me ? setMaking(true) : openWallet());
  if (teams === null) return <div className={r.page} aria-busy="true" />;

  return (
    <div className={r.page}>
      {network === "mainnet" ? (
        <TeamTank level={0}>
          <h1 className={s.figure}>Teams are on the test networks for now.</h1>
        </TeamTank>
      ) : teams.length === 0 ? (
        <>
          <TeamTank
            level={0.5}
            action={
              <button type="button" className={`${h.claim} ${s.floatBtn}`} onClick={start}>
                {me ? "New team" : "Connect wallet"}
                <span className={h.claimArrow} aria-hidden="true">
                  <span className="ah-glyph">→</span>
                </span>
              </button>
            }
          >
            <h1 className={s.figure}>Pay people together.</h1>
            <p className={h.note}>Money moves only when enough of you approve.</p>
          </TeamTank>
          <p className={s.quiet}>Invited? Open the link you were sent.</p>
        </>
      ) : (
        <>
          <div className={s.title}>
            <h1>Teams</h1>
          </div>
          <div className={s.tiles}>
            {teams.map((t, i) => {
              const team = full[t.id];
              return (
                <Link key={t.id} href={`/team/${t.id}`} className={s.tile} style={{ "--tile": TILES[i % TILES.length] } as CSSProperties}>
                  <span className={s.tileName}>{t.name}</span>
                  <span className={s.tileFoot}>
                    {team ? <Faces members={team.members} size={36} /> : <span />}
                    {waiting.some((w) => w.request.teamId === t.id) ? <span className={s.needs}>Needs you</span> : team?.required ? `${team.required} of ${team.members.length} approve` : team ? "Setting up" : ""}
                  </span>
                </Link>
              );
            })}
            <button type="button" className={s.tile} style={{ "--tile": "#f3f4f0" } as CSSProperties} onClick={start}>
              <span className={s.tileName}>+ New team</span>
            </button>
          </div>
        </>
      )}
      {making && <NewTeam onClose={() => setMaking(false)} />}
    </div>
  );
}

function NewTeam({ onClose }: { onClose: () => void }) {
  const { network, me } = useStore();
  const router = useRouter();
  const [name, setName] = useState("");
  const [mine, setMine] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      const { team, secret } = await teamApi.create({ network, name, member: { name: mine, address: me! } });
      router.push(`/team/${team.id}`);
      remember({ id: team.id, network, name: team.name }, { keyHash: team.members[0]!.keyHash, secret });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };
  return (
    <Modal title="New team" onClose={onClose}>
      <form
        className={s.form}
        onSubmit={(e) => {
          e.preventDefault();
          void go();
        }}
      >
        <Field label="Team name">
          <input className={s.input} value={name} onChange={(e) => setName(e.target.value)} placeholder="Acme" maxLength={40} />
        </Field>
        <Field label="Your name">
          <input className={s.input} value={mine} onChange={(e) => setMine(e.target.value)} placeholder="Sneha" maxLength={40} />
        </Field>
        {error && <Problem>{error}</Problem>}
        <Button type="submit" className={s.go} busy={busy} disabled={!name.trim() || !mine.trim() || !me}>
          Create team
        </Button>
      </form>
    </Modal>
  );
}
