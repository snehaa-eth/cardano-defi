"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ahead/Button";
import btn from "@/components/ahead/Button.module.css";
import { CopyButton } from "@/components/ahead/CopyButton";
import { TxRef } from "@/components/ahead/TxRef";
import h from "@/components/dashboard/Hero.module.css";
import { Breakdown } from "@/components/modal/Modal";
import { STREAMS_CREATED } from "@/components/motion/Celebrate";
import { Loading } from "@/components/region/Region";
import { amt, countdown, shortAddress, withUnit } from "@/lib/format";
import { useNow, useStore } from "@/lib/store";
import { locked, type Token } from "@/lib/stream";
import type { RequestFacts } from "@/lib/team";
import { remember, secretOf, teamApi, type RequestState } from "@/lib/teams";
import { tokenOf } from "@/lib/tokens";
import { day, People, Problem, ShareButton, STATE, TeamTank, when } from "./bits";
import { usePhoneWithoutWallet } from "./JoinView";
import s from "./Team.module.css";
import { approval, openTeam, sendRequest, teamError, useMyKey, useTeam, type LiveRequest, type TeamData } from "./useTeam";

/** `100 USDM`: no trailing zeros, for the big figure. */
const short = (q: bigint) => amt(q, "headline").replace(/\.00$/, "");
const nameOf = (unit: string): Token | null => (unit === "lovelace" ? "ADA" : tokenOf(unit.slice(0, 56), unit.slice(56)));
const VERB = { create: "start", pause: "pause", resume: "resume", cancel: "cancel", send: "send" } as const;

/** The link a teammate opens: what happens, then their decision. */
export function RequestView({ id }: { id: string }) {
  const [teamId, setTeamId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    teamApi.request(id).then((x) => setTeamId(x.team.id), (e: Error) => setError(e.message));
  }, [id]);
  const { data, error: readError, refresh } = useTeam(teamId);
  const request = data?.requests.find((x) => x.id === id);
  if (error) return <Problem>{error}</Problem>;
  if (!data) return readError ? <Problem>{readError}</Problem> : <Loading heights={[260, 240]} />;
  if (!request) return <Problem>This request is too old to show.</Problem>;
  return <Request data={data} x={request} refresh={refresh} />;
}

const OVER: Partial<Record<RequestState, string>> = {
  expired: "Time ran out. Nothing was sent.",
  outdated: "Something changed, so this can't be sent. Ask again.",
  declined: "Too many people declined. No money moved.",
  closed: "This request was cancelled. No money moved.",
};

function Request({ data, x, refresh }: { data: TeamData; x: LiveRequest; refresh: () => Promise<void> }) {
  const { team } = data;
  const { wallet, me, openWallet } = useStore();
  const myKey = useMyKey();
  const phone = usePhoneWithoutWallet();
  const now = useNow(1000);
  const [read, setRead] = useState<{ tx: string; facts?: RequestFacts; bad?: string } | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // What the transaction itself does, read here; never the server's word for it.
  useEffect(() => {
    let on = true;
    void (async () => {
      const { readRequest } = await import("@/lib/team");
      const facts = await readRequest(await openTeam(team), x.tx, x.kind);
      if (on) setRead({ tx: x.tx, facts });
    })().catch((e: unknown) => on && setRead({ tx: x.tx, bad: teamError(e) }));
    return () => {
      on = false;
    };
    // The team's members and rule never change once it is finished.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [x.tx, x.kind, team.id]);

  const member = myKey !== null && team.members.some((m) => m.keyHash === myKey);
  const did = member && x.signed.includes(myKey!);
  const said = member && x.declined.includes(myKey!);
  const live = x.state === "open" || x.state === "ready";
  const left = Math.max(0, team.required! - x.signed.length);
  const facts = read?.facts;
  const label = left === 1 ? `Approve and ${VERB[x.kind]}` : "Approve";

  const run = async (job: () => Promise<void>) => {
    setError(null);
    try {
      await job();
      await refresh();
    } catch (e) {
      setError(teamError(e));
    } finally {
      setStep(null);
    }
  };
  const send = async (r: Parameters<typeof sendRequest>[1]) => {
    setStep("Sending…");
    if (!(await sendRequest(team, r))) throw new Error("Sent, but not confirmed yet. Check back in a few minutes.");
    const one = facts?.streams[0];
    if (x.kind === "create" && one) {
      const sum = facts.streams.reduce((t, f) => t + f.after.amount, 0n);
      const token = tokenOf(one.after.tokenPolicy, one.after.tokenName) ?? "";
      window.dispatchEvent(
        new CustomEvent(STREAMS_CREATED, {
          detail: { ids: facts.streams.map((f) => f.id), txHash: x.txHash, token, amount: amt(sum, "headline"), headline: "Approved together", sub: `Starts ${when(Number(one.after.startTime))}` },
        }),
      );
    }
  };
  const approve = () =>
    run(async () => {
      setStep("Approve in your wallet…");
      const { request } = await teamApi.approve(x.id, await approval(read!.tx, team, wallet!.id));
      remember({ id: team.id, network: team.network, name: team.name });
      if (request.signed.length >= team.required! && request.signed.includes(request.by)) await send(request);
    });

  return (
    <>
      {facts ? (
        <What data={data} x={x} facts={facts} level={x.signed.length / team.required!} />
      ) : read?.bad ? (
        <Problem>{read.bad}</Problem>
      ) : (
        <Loading heights={[260]} />
      )}

      <section className={`${s.act} ${live ? s.stickyAct : ""}`} data-tone={x.kind === "resume" || !live ? "grey" : undefined}>
        <People members={team.members} request={x} myKey={myKey} />
        <span className={s.count}>
          {live ? `${x.signed.length} of ${team.required} approved${now ? ` · ${countdown((facts?.until ?? x.deadline) / 1000 - now)} left` : ""}` : x.state === "done" ? "✓ Approved and sent" : STATE[x.state]}
        </span>
        {OVER[x.state] && <p>{OVER[x.state]}</p>}
        {error && <Problem>{error}</Problem>}

        {!live ? (
          <Link href={`/team/${team.id}`} className={`${btn.button} ${s.go}`}>
            Open {team.name}
          </Link>
        ) : !facts ? null : x.state === "ready" ? (
          <Button className={s.go} busy={step !== null} onClick={() => void run(() => send(x))}>
            {step ?? "Send now"}
          </Button>
        ) : !me ? (
          phone ? (
            <>
              <p>Open this in your wallet app&apos;s browser, or on a computer.</p>
              <ShareButton className={s.go} path={`/r/${x.id}`} text={x.title} />
            </>
          ) : (
            <Button className={s.go} onClick={openWallet}>
              Connect wallet
            </Button>
          )
        ) : myKey === null ? null : !member ? (
          <p>Switch to the wallet you joined with.</p>
        ) : did ? (
          <>
            <p>You approved. Send the link to {left === 1 ? "one more person" : `${left} more people`}.</p>
            <ShareButton className={s.go} path={`/r/${x.id}`} text={`${team.name} needs your approval: ${x.title}`} />
            {myKey === x.by && secretOf(team.id) && (
              <button type="button" className={s.textBtn} disabled={step !== null} onClick={() => void run(async () => void (await teamApi.close(x.id, team.id)))}>
                Cancel request
              </button>
            )}
          </>
        ) : said ? (
          <>
            <p>You declined.</p>
            <button type="button" className={s.textBtn} disabled={step !== null} onClick={() => void approve()}>
              {step ?? "Approve instead"}
            </button>
          </>
        ) : (
          <>
            <Button className={s.go} busy={step !== null} onClick={() => void approve()}>
              {step ?? label}
            </Button>
            {secretOf(team.id) && (
              <button type="button" className={s.textBtn} disabled={step !== null} onClick={() => void run(async () => void (await teamApi.decline(x.id, team.id)))}>
                Decline
              </button>
            )}
          </>
        )}
      </section>

      {facts && (
        <details className={s.details}>
          <summary>Details</summary>
          <div className={s.wrapRows}>
            <Breakdown total={false} rows={detailRows(x, facts)} />
          </div>
          {x.state === "done" && <TxRef hash={x.txHash}>Transaction</TxRef>}
        </details>
      )}
      {live && (
        <div className={s.foot}>
          <Link href={`/team/${team.id}`} className={s.textBtn} style={{ display: "grid", placeItems: "center" }}>
            Open {team.name}
          </Link>
        </div>
      )}
    </>
  );
}

function detailRows(x: LiveRequest, facts: RequestFacts): [string, string][] {
  const a = facts.streams[0]?.after;
  return [
    ...(a ? ([["Starts", when(Number(a.startTime))], ["Ends", day(Number(a.endTime))], ["Cliff", a.cliffTime > a.startTime ? day(Number(a.cliffTime)) : "None"]] as [string, string][]) : []),
    ...(x.kind === "create" ? facts.streams.map((f): [string, string] => ["To", f.recipient!]) : []).slice(0, 1),
    ...(x.kind === "create" ? ([["Fee", "1% of each withdrawal"]] as [string, string][]) : []),
    ["Approve by", when(facts.until ?? x.deadline)],
  ];
}

/** What the request does, in one look. */
function What({ data, x, facts, level }: { data: TeamData; x: LiveRequest; facts: RequestFacts; level: number }) {
  const { team } = data;
  const asker = team.members.find((m) => m.keyHash === x.by)?.name ?? "A teammate";
  const kicker = `${asker} asks · ${team.name}`;
  const one = facts.streams[0];
  const done = x.state === "done";

  if (x.kind === "create" && one) {
    const a = one.after;
    const token = tokenOf(a.tokenPolicy, a.tokenName);
    const same = facts.streams.every((f) => f.after.tokenPolicy === a.tokenPolicy && f.after.tokenName === a.tokenName);
    const sum = facts.streams.reduce((t, f) => t + f.after.amount, 0n);
    const span = Number(a.endTime - a.startTime) / 1000;
    const many = facts.streams.length > 1;
    return (
      <TeamTank compact kicker={kicker} level={done ? 1 : level}>
        <h1 className={s.figure}>{token && same ? <>{short(sum)} <small>{token}</small></> : "Mixed or unknown tokens"}</h1>
        {many ? (
          <>
            <span className={s.to}>to {facts.streams.length} people</span>
            <div className={s.payees}>
              {facts.streams.map((f) => {
                const t = tokenOf(f.after.tokenPolicy, f.after.tokenName);
                return (
                  <div key={f.id}>
                    <span>
                      {f.name} · {shortAddress(f.recipient!)}
                    </span>
                    <b>{t ? withUnit(short(f.after.amount), t) : "unknown token"}</b>
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          <>
            <span className={s.to}>to {one.name}</span>
            <span className={s.addr}>
              {shortAddress(one.recipient!)}
              <CopyButton value={one.recipient!} label="Copy address" />
            </span>
          </>
        )}
        <div className={s.pillRow}>
          {token && same && span > 0 && <span className={s.pill}>{amt((sum * 86_400n) / BigInt(Math.round(span)), "headline")} a day</span>}
          <span className={s.pill}>{Math.max(1, Math.round(span / 86_400))} days</span>
        </div>
        <span className={h.note}>Starts {when(Number(a.startTime))}</span>
      </TeamTank>
    );
  }
  if (x.kind === "send") {
    const p = facts.pays[0]!;
    const list = Object.entries(p.value).filter(([u]) => u !== "lovelace" || Object.keys(p.value).length === 1);
    return (
      <TeamTank compact kicker={kicker}>
        <h1 className={s.figure}>
          Send{" "}
          {list.map(([u, q]) => {
            const t = nameOf(u);
            return t ? (
              <span key={u}>
                {short(q)} <small>{t}</small>
              </span>
            ) : (
              <span key={u}>an unknown token</span>
            );
          })}
        </h1>
        <span className={s.mono}>{p.address}</span>
        <span className={s.pillRow}>
          <span className={s.pill}>Leaves once approved</span>
        </span>
      </TeamTank>
    );
  }
  const before = data.streams.find((m) => x.streamIds.includes(m.id));
  const name = one?.name ?? before?.name ?? "this stream";
  const back = x.kind === "cancel" && !done && before ? locked(before) - (one?.locked ?? 0n) : null;
  return (
    <TeamTank compact kicker={kicker} tone={x.kind === "pause" ? "pink" : x.kind === "resume" ? "mint" : "salmon"}>
      <h1 className={`${s.figure} ${s.figureS}`}>
        {{ pause: "Pause", resume: "Resume", cancel: "Cancel" }[x.kind as "pause"]} {name}
      </h1>
      <span className={s.to}>
        {x.kind === "cancel" && before?.pausedAt != null ? "Already paused, so nothing more is paid" : x.kind === "resume" ? `Ends ${one ? day(Number(one.after.endTime)) : ""}` : `Pay runs until ${when(x.kind === "pause" && one ? Number(one.after.pausedAt) : (facts.until ?? x.deadline))}`}
      </span>
      {back !== null && before && (
        <span className={s.pillRow}>
          <span className={s.pill}>
            {withUnit(amt(back, "headline"), before.token)} back to {team.name}
          </span>
        </span>
      )}
    </TeamTank>
  );
}
