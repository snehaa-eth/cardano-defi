"use client";

import Link from "next/link";
import { useEffect, useState, type CSSProperties } from "react";
import { Button } from "@/components/ahead/Button";
import btn from "@/components/ahead/Button.module.css";
import { TokenIcon } from "@/components/ahead/TokenIcon";
import d from "@/components/dashboard/Dashboard.module.css";
import { flowPerDay, pickLanes } from "@/components/dashboard/dashMath";
import h from "@/components/dashboard/Hero.module.css";
import { LaneList } from "@/components/dashboard/Lanes";
import n from "@/components/dashboard/NetCard.module.css";
import c from "@/components/dashboard/StreamsCard.module.css";
import { Modal } from "@/components/modal/Modal";
import { Ticker, tokens } from "@/components/motion/Ticker";
import { Loading } from "@/components/region/Region";
import r from "@/components/region/Region.module.css";
import { amt, countdown, usd, withUnit } from "@/lib/format";
import { useNow } from "@/lib/store";
import { locked, type Stream, type Token } from "@/lib/stream";
import { teamApi, type TeamRecord } from "@/lib/teams";
import { Face, Faces, Problem, ShareButton, STATE, TeamTank } from "./bits";
import { ADA_LOW, AddMoney, SendMoney } from "./Money";
import { StreamSheet } from "./StreamSheet";
import s from "./Team.module.css";
import { teamError, useMyKey, useTeam, type LiveRequest, type TeamData } from "./useTeam";

export function TeamView({ id }: { id: string }) {
  const { data, error, refresh } = useTeam(id);
  const myKey = useMyKey();
  return (
    <div className={`${r.page} ${d.root}`}>
      {data ? (
        data.team.required === null ? (
          <Setup team={data.team} myKey={myKey} refresh={refresh} />
        ) : (
          <Home data={data} myKey={myKey} refresh={refresh} />
        )
      ) : error ? null : (
        <Loading heights={[40, 320, 200]} />
      )}
      {error && <Problem>{error}</Problem>}
    </div>
  );
}

function Title({ team }: { team: TeamRecord }) {
  return (
    <div className={s.title}>
      <Link href="/team?all=1" className={s.back}>
        ← Teams
      </Link>
      <h1>{team.name}</h1>
      <Faces members={team.members} size={36} />
      {team.required !== null && (
        <span className={s.rule}>
          {team.required} of {team.members.length} approve
        </span>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- setting up

function Setup({ team, myKey, refresh }: { team: TeamRecord; myKey: string | null; refresh: () => Promise<void> }) {
  const [picked, setPicked] = useState<number | null>(null);
  const [check, setCheck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const owner = team.members[0]!;
  const count = team.members.length;
  // More than half, until someone picks.
  const need = Math.min(picked ?? Math.floor(count / 2) + 1, count);
  const act = async (job: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await job();
      await refresh();
    } catch (e) {
      setError(teamError(e));
      setCheck(false);
    } finally {
      setBusy(false);
    }
  };

  if (myKey !== owner.keyHash) {
    return (
      <>
        <Title team={team} />
        <TeamTank level={0.4} kicker="You're in">
          <h2 className={s.figure}>Nothing to do yet.</h2>
          <p className={h.note}>{owner.name} is finishing setup.</p>
        </TeamTank>
      </>
    );
  }
  return (
    <>
      <Title team={team} />
      <div className={d.hero}>
        <TeamTank level={count / 5} kicker="Invite your team">
          <h2 className={s.figure}>
            {count === 1 ? "Just you so far" : `${count} people`}
          </h2>
          <p className={h.note}>Send everyone the same link.</p>
          <span style={{ "--ring": "#0f0f0f", "--face": "48px" } as CSSProperties}>
            <Faces members={team.members} size={48} />
          </span>
          <span className={h.ctas}>
            <ShareButton className={s.white} kind="outline" label="Copy invite link" path={`/join/${team.id}`} text={`Join ${team.name} on Hyperfluid`} />
          </span>
        </TeamTank>
        <section className={s.act} data-tone="yellow">
          <span className={s.kicker}>Who must approve</span>
          <div className={s.stepper}>
            <button type="button" className={s.step} aria-label="Fewer" disabled={need <= 1} onClick={() => setPicked(need - 1)}>
              −
            </button>
            <span className={s.need} aria-live="polite">
              {need} <small>of {count}</small>
            </span>
            <button type="button" className={s.step} aria-label="More" disabled={need >= count} onClick={() => setPicked(need + 1)}>
              +
            </button>
          </div>
          <p>
            {count === 1
              ? "Invite someone first."
              : need === count
                ? "Lose one wallet and the money is stuck for good."
                : need === 1
                  ? "Anyone can move the money alone."
                  : `Any ${need} can move the money.`}
          </p>
          <Button className={s.go} disabled={count < 2 || busy} onClick={() => setCheck(true)}>
            Finish
          </Button>
        </section>
      </div>
      {error && <Problem>{error}</Problem>}
      {count > 1 && (
        <section className={c.card}>
          <div className={s.stack}>
            {team.members.map((m, i) => (
              <div key={m.keyHash} className={s.row}>
                <Face name={m.name} i={i} />
                <span className={s.rowName}>{m.keyHash === myKey ? `${m.name} (you)` : m.name}</span>
                {m.keyHash !== myKey && (
                  <button type="button" className={s.x} aria-label={`Remove ${m.name}`} disabled={busy} onClick={() => void act(() => teamApi.remove(team.id, m.keyHash))}>
                    ×
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
      {check && (
        <Modal title="Lock this team?" onClose={() => setCheck(false)}>
          <p className={s.error}>People and approvals can&apos;t change later.</p>
          <div className={s.stack}>
            {team.members.map((m, i) => (
              <div key={m.keyHash} className={s.row} style={{ background: "#f3f4f0" }}>
                <Face name={m.name} i={i} />
                <span className={s.rowName}>{m.name}</span>
                <span className={s.rowNote}>…{m.address.slice(-6)}</span>
              </div>
            ))}
          </div>
          <p className={s.quiet}>
            {need} of {count} must approve. Check each wallet ending with its owner.
          </p>
          <Button className={s.go} busy={busy} onClick={() => void act(() => teamApi.finish(team.id, need, team.members.map((m) => m.keyHash)))}>
            Lock team
          </Button>
          <button type="button" className={s.textBtn} onClick={() => setCheck(false)}>
            Go back
          </button>
        </Modal>
      )}
    </>
  );
}

// ---------------------------------------------------------------- the team's home

type Tab = "live" | "requests" | "members";

function Home({ data, myKey, refresh }: { data: TeamData; myKey: string | null; refresh: () => Promise<void> }) {
  const { team, requests, balances, streams, address } = data;
  const sec = useNow(1000);
  const now = sec ?? 0;
  const [modal, setModal] = useState<"add" | "send" | Stream | null>(null);
  const [tab, setTab] = useState<Tab>("live");
  const member = team.members.some((m) => m.keyHash === myKey);
  const open = requests.find((x) => x.state === "open" || x.state === "ready");
  const held = (Object.entries(balances) as [Token, bigint][]).filter(([t, q]) => q > 0n && t !== "ADA");
  const free = held.reduce((t, [, q]) => t + q, 0n);
  const streaming = streams.filter((x) => x.token !== "ADA").reduce((t, m) => t + locked(m), 0n);
  const { lanes, total } = pickLanes(streams, address, now, 20);
  const past = requests.filter((x) => x !== open);

  const pill = !member ? null : free === 0n ? (
    <button type="button" className={`${h.claim} ${s.floatBtn}`} onClick={() => setModal("add")}>
      Add money <Arrow />
    </button>
  ) : open ? null : (
    <Link href={`/create?team=${team.id}`} className={h.claim}>
      New stream <Arrow />
    </Link>
  );

  return (
    <>
      <Title team={team} />
      <div className={d.hero}>
        <TeamTank level={free + streaming === 0n ? 0 : Number((free * 1000n) / (free + streaming)) / 1000} kicker={`${team.name} has`} action={pill}>
          <span className={`${h.total} ah-display`}>{usd(free)}</span>
          {free === 0n && streaming === 0n ? (
            <span className={h.note}>Add money to start paying.</span>
          ) : (
            <span className={h.note}>
              {held.map(([t, q]) => (
                <span key={t} className={h.token}>
                  <TokenIcon token={t} size={18} />
                  <b>{amt(q, "headline")}</b> {t}
                </span>
              ))}
              {streaming > 0n && <span>+ {usd(streaming)} in streams</span>}
            </span>
          )}
          {balances.ADA > 0n && balances.ADA < ADA_LOW && <span className={h.secondary}>Low on ADA for network costs</span>}
          {!member && myKey ? (
            <span className={h.note}>Switch to the wallet you joined with.</span>
          ) : (
            member &&
            free > 0n && (
              <span className={h.ctas}>
                <button type="button" className={`${d.connectCta} ${s.tankBtn}`} onClick={() => setModal("add")}>
                  + Add money
                </button>
                <button type="button" className={`${d.connectCta} ${s.tankBtn}`} disabled={Boolean(open)} onClick={() => setModal("send")}>
                  Send
                </button>
              </span>
            )
          )}
        </TeamTank>
        {open ? <NeedsYou x={open} team={team} myKey={myKey} now={now} /> : <PayingOut streams={streams} address={address!} now={now} />}
      </div>

      <section className={c.card}>
        <div className={c.head}>
          <h2 className={c.title}>
            Streams <span className={c.count}>({total})</span>
          </h2>
          <div className={c.tabs} role="tablist" aria-label={team.name}>
            {(["live", "requests", "members"] as const).map((k) => (
              <button key={k} type="button" role="tab" id={`team-${k}`} aria-selected={tab === k} aria-controls="team-panel" className={c.tab} onClick={() => setTab(k)}>
                {{ live: "Live", requests: "Requests", members: "Members" }[k]}
              </button>
            ))}
          </div>
        </div>
        <div role="tabpanel" id="team-panel" aria-labelledby={`team-${tab}`}>
          {tab === "live" ? (
            lanes.length > 0 && sec !== null ? (
              <LaneList lanes={lanes} now={now} selfName={team.name} onOpen={setModal} />
            ) : (
              <p className={c.note}>No streams yet.</p>
            )
          ) : tab === "requests" ? (
            past.length > 0 ? (
              <div className={s.stack}>
                {past.map((x) => (
                  <Link key={x.id} href={`/r/${x.id}`} className={s.row}>
                    <span className={s.rowName}>{x.title}</span>
                    <span className={s.rowNote}>{STATE[x.state]}</span>
                  </Link>
                ))}
              </div>
            ) : (
              <p className={c.note}>Finished requests show up here.</p>
            )
          ) : (
            <Members data={data} myKey={myKey} />
          )}
        </div>
      </section>

      {modal === "add" && <AddMoney data={data} onClose={() => setModal(null)} onDone={refresh} />}
      {modal === "send" && <SendMoney data={data} onClose={() => setModal(null)} />}
      {modal && typeof modal === "object" && <StreamSheet data={data} m={streams.find((x) => x.id === modal.id) ?? modal} member={member} onClose={() => setModal(null)} />}
    </>
  );
}

const Arrow = () => (
  <span className={h.claimArrow} aria-hidden="true">
    <span className="ah-glyph">→</span>
  </span>
);

/** The yellow card while something waits. */
function NeedsYou({ x, team, myKey, now }: { x: LiveRequest; team: TeamRecord; myKey: string | null; now: number }) {
  const mine = team.members.some((m) => m.keyHash === myKey) && !x.signed.includes(myKey!);
  const ready = x.state === "ready";
  return (
    <section className={`${s.act} ${s.first}`} data-tone="yellow">
      <span className={s.kicker}>{ready ? "Ready to send" : mine ? "Needs you" : "Waiting for the team"}</span>
      <div className={s.stack} style={{ gap: 14 }}>
        <h2>{x.title}</h2>
        <Faces members={team.members} request={x} />
        <span className={s.count}>
          {x.signed.length} of {team.required} approved{now > 0 && ` · ${countdown(x.deadline / 1000 - now)} left`}
        </span>
      </div>
      <div className={s.stack}>
        {mine || ready ? (
          <Link href={`/r/${x.id}`} className={`${btn.button} ${s.go}`}>
            {ready ? "Send now" : "Review"}
          </Link>
        ) : (
          <>
            <ShareButton className={s.go} path={`/r/${x.id}`} text={`${team.name} needs your approval: ${x.title}`} />
            <Link href={`/r/${x.id}`} className={s.textBtn} style={{ display: "grid", placeItems: "center" }}>
              Open
            </Link>
          </>
        )}
      </div>
    </section>
  );
}

/** The yellow card the rest of the time: what leaves a day. */
function PayingOut({ streams, address, now }: { streams: Stream[]; address: string; now: number }) {
  const { outPerDay, outCount } = flowPerDay(streams, address, now);
  const flowing = streams.some((m) => m.start <= now && m.pausedAt === null);
  return (
    <section className={n.card} aria-label="Paying out per day">
      <span className={n.kicker}>{outPerDay > 0n && !flowing ? "Starts soon" : "Paying out"}</span>
      <div className={n.main}>
        <span className={`${n.big} ah-display`}>{usd(outPerDay)}</span>
        <span className={n.unit}>/day</span>
      </div>
      <span className={n.sec}>{outCount === 0 ? "Nothing streaming yet" : `to ${outCount} ${outCount === 1 ? "person" : "people"}`}</span>
      {outPerDay > 0n && flowing && (
        <span className={n.sec}>
          <Ticker value={tokens(outPerDay / 86_400n)} decimals={6} roll={2} prefix="$" /> every second
        </span>
      )}
    </section>
  );
}

function Members({ data, myKey }: { data: TeamData; myKey: string | null }) {
  const { team, balances, address } = data;
  const file = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ app: "Hyperfluid", ...team, address }, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${team.name}-team.json`;
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className={s.stack}>
      {team.members.map((m, i) => (
        <div key={m.keyHash} className={s.row}>
          <Face name={m.name} i={i} />
          <span className={s.rowName}>{m.keyHash === myKey ? `${m.name} (you)` : m.name}</span>
          <span className={s.rowNote}>…{m.address.slice(-6)}</span>
        </div>
      ))}
      <div className={s.row}>
        <span className={s.rowName}>Network costs</span>
        <span className={s.rowNote}>{withUnit(amt(balances.ADA, "headline"), "ADA")}</span>
      </div>
      <div className={s.row}>
        <span className={s.rowName}>Team file: your way to the money without us</span>
        <Button kind="outline" size="small" onClick={file}>
          Download
        </Button>
      </div>
    </div>
  );
}
