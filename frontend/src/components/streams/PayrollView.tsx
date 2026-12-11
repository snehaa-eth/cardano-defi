"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ahead/Button";
import { Breakdown } from "@/components/modal/Modal";
import f from "@/components/form/Form.module.css";
import r from "@/components/region/Region.module.css";
import { Panel } from "@/components/region/Region";
import { Select } from "@/components/form/Select";
import { amt, shortAddress, tryRaw, withUnit } from "@/lib/format";
import { CONTACTS, ME } from "@/lib/mock";
import { useStore } from "@/lib/store";
import { BATCH_FEE, BATCH_MAX, feeOn } from "@/lib/stream";
import s from "./Streams.module.css";

const DAY = 86_400;
const PEOPLE = Object.entries(CONTACTS).filter(([a, c]) => a !== ME && c.role !== "Fees" && c.role !== "Treasury");

interface Line {
  recipient: string;
  amount: string;
}

/** The five builders, 10,000 USDM a month between them. */
const START: Line[] = PEOPLE.slice(0, 5).map(([a], i) => ({ recipient: a, amount: ["2500", "2000", "2000", "1500", "2000"][i]! }));

/**
 * Screen 6 · Batch Payroll. Five recipients, one approval: five stream UTxOs and five Stream NFTs in one transaction,
 * each streaming its monthly amount over 30 days. Capped at 5 in v1.
 */
export function PayrollView() {
  const { me, balances, busy, create, openWallet } = useStore();
  const [lines, setLines] = useState<Line[]>(START);
  const [made, setMade] = useState<string[] | null>(null);

  const set = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const total = lines.reduce((a, l) => a + (tryRaw(l.amount) ?? 0n), 0n);
  const batchFee = BATCH_FEE * BigInt(lines.length);
  const streamFee = feeOn(total);

  const problem =
    lines.length === 0 ? "Add at least one recipient." :
    lines.some((l) => !tryRaw(l.amount)) ? "Every row needs an amount above zero." :
    new Set(lines.map((l) => l.recipient)).size !== lines.length ? "One row per recipient." :
    total + batchFee > balances.USDM ? "Not enough tUSDM in the wallet." : null;

  const submit = async () => {
    if (problem) return;
    const now = Math.floor(Date.now() / 1000);
    const ids = await create(
      lines.map((l) => ({
        name: `Payroll · ${CONTACTS[l.recipient]?.name ?? "Builder"}`,
        recipient: l.recipient,
        token: "USDM" as const,
        deposit: tryRaw(l.amount)!,
        start: now,
        end: now + 30 * DAY,
        cliff: now,
      })),
      true,
    );
    setMade(ids);
  };

  return (
    <main className={r.page}>
      <header className={r.head}>
        <div className={r.headText}>
          <h1 className={`${r.title} ah-display`}>Batch payroll</h1>
        </div>
      </header>

      <div className={r.cols}>
        <div className={r.col}>
          <Panel index="01" title="Recipients" right={`${lines.length}/${BATCH_MAX} · USDM · 30d`}>
            <div className={f.form}>
              <div className={s.payHead} aria-hidden="true">
                <span />
                <span className="ah-label">Name</span>
                <span className="ah-label">Role</span>
                <span className="ah-label">Per month</span>
                <span />
              </div>
              <div className={s.payRows}>
                {lines.map((l, i) => (
                  <div key={i} className={s.payRow}>
                    <span className={s.payN}>{String(i + 1).padStart(2, "0")}</span>
                    <Select
                      compact
                      label={`Recipient ${i + 1}`}
                      value={l.recipient}
                      onChange={(v) => set(i, { recipient: v })}
                      options={PEOPLE.map(([a, c]) => {
                        const taken = lines.some((x, j) => j !== i && x.recipient === a);
                        return { value: a, label: c.name, sub: taken ? "Already in batch" : shortAddress(a), disabled: taken };
                      })}
                    />
                    <span className={s.payRole}>{CONTACTS[l.recipient]?.role ?? "·"}</span>
                    <input className={`${s.input} ${s.mono}`} inputMode="decimal" value={l.amount} onChange={(e) => set(i, { amount: e.target.value })} aria-label={`Amount per month ${i + 1}`} />
                    <button type="button" className={s.remove} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} aria-label={`Remove row ${i + 1}`}>
                      <span className="ah-glyph">×</span>
                    </button>
                  </div>
                ))}
              </div>
              <div>
                <Button
                  size="small"
                  kind="outline"
                  glyph="+"
                  disabled={lines.length >= BATCH_MAX}
                  onClick={() => setLines((ls) => [...ls, { recipient: PEOPLE.find(([a]) => !ls.some((l) => l.recipient === a))?.[0] ?? PEOPLE[0]![0], amount: "1000" }])}
                >
                  {lines.length >= BATCH_MAX ? `${BATCH_MAX} max` : "Add recipient"}
                </Button>
              </div>
              <p className={f.note}>v1 caps a batch at {BATCH_MAX}: 50 would exceed Cardano&apos;s tx size limit.</p>
            </div>
          </Panel>

          {made && (
            <Panel index="03" title={`${made.length} streams created`}>
              <div className={s.created}>
                {made.map((id) => (
                  <Link key={id} href={`/streams/${id}`}>
                    {id} →
                  </Link>
                ))}
                <Link href="/admin">Admin →</Link>
              </div>
            </Panel>
          )}
        </div>

        <div className={r.col}>
          <Panel index="02" title="Summary">
            <div className={f.form}>
              <Breakdown
                rows={[
                  ["Streams", String(lines.length)],
                  ["Batch fee", withUnit(amt(batchFee, "headline"), "USDM")],
                  ["Stream fee · 1%", withUnit(amt(streamFee, "headline"), "USDM")],
                  ["Total locked", withUnit(amt(total, "headline"), "USDM")],
                ]}
              />
              {problem && (
                <span className={`${f.help} ${f.helpError}`} role="alert">
                  <span className={f.swatch} aria-hidden="true" />
                  {problem}
                </span>
              )}
              {!me ? (
                <Button className={f.wide} onClick={openWallet}>
                  Connect wallet
                </Button>
              ) : (
                <Button glyph="→" className={f.wide} busy={busy === "batch"} disabled={Boolean(problem)} onClick={() => void submit()}>
                  {busy === "batch" ? "Signing…" : `Create ${lines.length} Streams in 1 Tx`}
                </Button>
              )}
            </div>
          </Panel>
        </div>
      </div>
    </main>
  );
}
