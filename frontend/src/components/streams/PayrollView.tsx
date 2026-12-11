"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ahead/Button";
import { Breakdown } from "@/components/modal/Modal";
import f from "@/components/form/Form.module.css";
import { TokenPicker } from "@/components/form/TokenPicker";
import r from "@/components/region/Region.module.css";
import { Panel } from "@/components/region/Region";
import { amt, looksLikeAddress, shortAddress, tryRaw, withUnit } from "@/lib/format";
import { NETWORKS } from "@/lib/networks";
import { useStore } from "@/lib/store";
import { BATCH_MAX, feeOn, nftLabel, type StreamToken } from "@/lib/stream";
import { testTicker } from "@/lib/tokens";
import s from "./Streams.module.css";

const DAY = 86_400;

interface Line {
  recipient: string;
  amount: string;
}

const EMPTY: Line = { recipient: "", amount: "1000" };

/**
 * Screen 6 · Batch Payroll. Up to five recipients, one approval: their stream UTxOs and Stream NFTs in one
 * transaction, each streaming its monthly amount of the chosen stablecoin over 30 days from now. Capped at 5 in v1.
 */
export function PayrollView() {
  const { me, balances, busy, create, openWallet, network, script } = useStore();
  const [lines, setLines] = useState<Line[]>([EMPTY]);
  const [token, setToken] = useState<StreamToken>("USDCx");
  const [made, setMade] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const set = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const total = lines.reduce((a, l) => a + (tryRaw(l.amount) ?? 0n), 0n);
  const streamFee = feeOn(total);

  const problem =
    script === null ? "The stream contract isn't built (blueprint/plutus.json is missing)." :
    lines.length === 0 ? "Add at least one recipient." :
    lines.some((l) => !looksLikeAddress(l.recipient)) ? `Every row needs a ${NETWORKS[network].label} address (addr_test1…).` :
    lines.some((l) => !tryRaw(l.amount)) ? "Every row needs an amount above zero." :
    new Set(lines.map((l) => l.recipient)).size !== lines.length ? "One row per recipient." :
    total > balances[token] ? `Not enough ${testTicker(token)} in the wallet.` : null;

  const submit = async () => {
    if (problem) return;
    setError(null);
    setMade(null);
    const now = Math.floor(Date.now() / 1000);
    const ids = await create(
      lines.map((l) => ({
        name: `Payroll · ${l.recipient === me ? "You" : shortAddress(l.recipient)}`,
        recipient: l.recipient,
        token,
        deposit: tryRaw(l.amount)!,
        start: now,
        end: now + 30 * DAY,
        cliff: now,
      })),
      true,
    ).catch((e: unknown) => {
      setError(e instanceof Error ? e.message : String(e));
      return null;
    });
    if (ids) setMade(ids);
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
          <Panel index="01" title="Recipients" right={`${lines.length}/${BATCH_MAX} · ${token} · 30d`}>
            <div className={f.form}>
              <div className={f.field}>
                <span className="ah-label">Token · every stream in the batch</span>
                <TokenPicker value={token} onChange={setToken} balances={me ? balances : undefined} />
              </div>
              <div className={s.payHead} aria-hidden="true">
                <span />
                <span className="ah-label">Recipient address</span>
                <span />
                <span className="ah-label">Per month</span>
                <span />
              </div>
              <div className={s.payRows}>
                {lines.map((l, i) => (
                  <div key={i} className={s.payRow}>
                    <span className={s.payN}>{String(i + 1).padStart(2, "0")}</span>
                    <input
                      className={`${s.input} ${s.mono}`}
                      value={l.recipient}
                      onChange={(e) => set(i, { recipient: e.target.value.trim() })}
                      placeholder="addr_test1…"
                      spellCheck={false}
                      aria-label={`Recipient address ${i + 1}`}
                    />
                    <span className={s.payRole}>{l.recipient && l.recipient === me ? "You" : ""}</span>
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
                  onClick={() => setLines((ls) => [...ls, EMPTY])}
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
                    {nftLabel(id)} →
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
                  ["Network", NETWORKS[network].label],
                  ["Streams", String(lines.length)],
                  ["Fee · 1%, taken at withdraw", withUnit(amt(streamFee, "headline"), token)],
                  ["Total locked", withUnit(amt(total, "headline"), token)],
                ]}
              />
              {error && (
                <span className={`${f.help} ${f.helpError}`} role="alert">
                  <span className={f.swatch} aria-hidden="true" />
                  {error}
                </span>
              )}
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
                <Button glyph="→" className={f.wide} busy={busy === "batch"} disabled={Boolean(problem) || busy !== null} onClick={() => void submit()}>
                  {busy === "batch" ? "Sign in wallet, then wait for a block…" : `Create ${lines.length} Streams in 1 Tx`}
                </Button>
              )}
            </div>
          </Panel>
        </div>
      </div>
    </main>
  );
}
