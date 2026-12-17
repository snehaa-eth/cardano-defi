"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ahead/Button";
import btn from "@/components/ahead/Button.module.css";
import { StreamMeter } from "@/components/ahead/StreamMeter";
import { Modal } from "@/components/modal/Modal";
import { amt, withUnit } from "@/lib/format";
import { useNow, useStore } from "@/lib/store";
import { streamed, type Stream } from "@/lib/stream";
import { Problem, when } from "./bits";
import s from "./Team.module.css";
import { ask, asked, HOUR, nowMs, teamError, type TeamData } from "./useTeam";

type Kind = "pause" | "resume" | "cancel";

/** One team stream: how far it is, and asking the team to pause or cancel it. */
export function StreamSheet({ data, m, member, onClose }: { data: TeamData; m: Stream; member: boolean; onClose: () => void }) {
  const { team } = data;
  const { wallet, openWallet } = useStore();
  const router = useRouter();
  const [kind, setKind] = useState<Kind | null>(null);
  const [hours, setHours] = useState<24 | 1>(24);
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const now = useNow(1000) ?? Date.now() / 1000;
  const until = now + hours * 3600;
  const open = data.requests.find((x) => x.state === "open" || x.state === "ready");
  const u = (x: bigint) => withUnit(amt(x, "headline"), m.token);
  const paused = m.pausedAt !== null;

  const go = async () => {
    if (!wallet) return openWallet();
    if (!kind) return;
    setError(null);
    const at = nowMs();
    const win = { from: at - 120_000, until: at + hours * HOUR };
    const verb = { pause: "Pause", resume: "Resume", cancel: "Cancel" }[kind];
    try {
      const x = await ask(
        team,
        wallet.id,
        { kind, title: `${verb} ${m.name}`.slice(0, 80), deadline: win.until },
        async (t, from) => {
          const su = (await t.contract.streams()).find((y) => y.stream.nft === m.id);
          if (!su) throw new Error("This stream changed. Refresh and try again.");
          return asked(await t[kind](from, su, win), [m.id]);
        },
        setStep,
      );
      router.push(`/r/${x.id}`);
    } catch (e) {
      setError(teamError(e));
      setStep(null);
    }
  };

  return (
    <Modal title={m.name} onClose={onClose}>
      <div className={s.stack}>
        <StreamMeter compact deposit={m.deposit} streamed={streamed(m, now)} token={m.token} mode={paused ? "paused" : now < m.start ? "draft" : "streaming"} />
        <span className={s.count}>
          {amt(streamed(m, now), "headline")} of {u(m.deposit)}
        </span>
      </div>
      {!member ? null : open ? (
        <Link href={`/r/${open.id}`} className={`${btn.button} ${s.go}`}>
          Open waiting request
        </Link>
      ) : (
        <>
          <div className={s.choices}>
            <button type="button" className={`${s.choice} ${paused ? s.mint : s.pink}`} aria-pressed={kind === (paused ? "resume" : "pause")} onClick={() => setKind(paused ? "resume" : "pause")}>
              <b>{paused ? "Resume" : "Pause"}</b>
              <span>{paused ? "Pay starts again" : "Restart any time"}</span>
            </button>
            <button type="button" className={`${s.choice} ${s.salmon}`} aria-pressed={kind === "cancel"} onClick={() => setKind("cancel")}>
              <b>Cancel stream</b>
              <span>The rest comes back</span>
            </button>
          </div>
          {kind && (
            <>
              <div className={s.times} role="group" aria-label="Time to approve">
                Team has
                {([24, 1] as const).map((x) => (
                  <Button key={x} size="small" kind={hours === x ? "ticket" : "outline"} aria-pressed={hours === x} onClick={() => setHours(x)}>
                    {x === 24 ? "24 hours" : "1 hour"}
                  </Button>
                ))}
              </div>
              <p>
                {kind === "resume" ? (
                  "Pay restarts from now, once approved."
                ) : paused ? (
                  `Already paused, so nothing more is paid. ${u(m.deposit - streamed(m, until))} comes back to ${team.name}.`
                ) : (
                  <>
                    Pay runs until <b>{when(until * 1000)}</b>.{kind === "cancel" && ` ${u(m.deposit - streamed(m, until))} comes back to ${team.name}.`}
                  </>
                )}
              </p>
              {error && <Problem>{error}</Problem>}
              <Button className={s.go} busy={step !== null} onClick={() => void go()}>
                {step ?? `Ask team to ${kind}`}
              </Button>
            </>
          )}
        </>
      )}
    </Modal>
  );
}
