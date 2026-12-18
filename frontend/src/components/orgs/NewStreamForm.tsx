"use client";

import { useEffect, useState } from "react";
import { CliffInfo, LabelWithInfo } from "@/components/form/InfoTip";
import { Button } from "@/components/ahead/Button";
import f from "@/components/form/Form.module.css";
import { TokenPicker } from "@/components/form/TokenPicker";
import { TokenIcon } from "@/components/ahead/TokenIcon";
import c from "@/components/streams/Create.module.css";
import { amt, looksLikeAddress, tryRaw, withUnit } from "@/lib/format";
import { NETWORKS } from "@/lib/networks";
import type { OrgAction } from "@/lib/orgActions";
import type { OrgView } from "@/lib/orgClient";
import { bpsToPercent, evenShares, MAX_SPLIT, percentToBps } from "@/lib/split";
import type { WalletTools } from "@/lib/store";
import type { StreamToken } from "@/lib/stream";
import { testTicker, type Token, TOKEN_INFO, tokenOn, tokensOn, TOKENS, unitString, zeroBalances } from "@/lib/tokens";
import o from "./Orgs.module.css";

const DAY = 86_400;
const CLIFFS = [0, 7, 30] as const;
const toInput = (unix: number) => new Date(unix * 1000).toISOString().slice(0, 10);
const fromInput = (v: string) => Math.floor(Date.parse(`${v}T00:00:00Z`) / 1000);

type Row = { address: string; value: string; name: string };

/** The treasury's balance per token, from the provider's unit list; null while it is being read. */
export function treasuryBalances(list: [string, bigint][] | null, network: OrgView["network"]): Record<Token, bigint> | null {
  if (!list) return null;
  const out = zeroBalances();
  const held = new Map(list);
  for (const t of TOKENS) if (t === "ADA" || tokenOn(t, network)) out[t] = held.get(unitString(t, network)) ?? 0n;
  return out;
}

/** "1234.5" for an amount input (no thousands separators). */
const plain = (raw: bigint) => amt(raw, "headline").replace(/,/g, "");

/**
 * A new stream from the treasury, as a proposal: pay one or more people (each their own amount), or split one total
 * between up to 3 by percentage. Building it is the next step; nothing is signed here.
 */
export function NewStreamForm({
  org,
  tools,
  busy,
  balances,
  onPropose,
}: {
  org: OrgView;
  tools: WalletTools;
  busy: boolean;
  /** What the treasury holds, per token; null while it is being read. */
  balances: Record<Token, bigint> | null;
  onPropose: (a: OrgAction) => void;
}) {
  const network = org.network;
  const [mode, setMode] = useState<"pay" | "split">("pay");
  const [token, setToken] = useState<StreamToken>("USDCx");
  const [picked, setPicked] = useState(false);
  const [rows, setRows] = useState<Row[]>([{ address: "", value: "", name: "" }]);
  const [total, setTotal] = useState("");
  const [title, setTitle] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [cliffDays, setCliffDays] = useState(0);

  useEffect(() => {
    const today = Math.floor(Date.now() / 1000);
    setStartDate(toInput(today));
    setEndDate(toInput(today + 30 * DAY));
  }, []);
  void tools;

  // Until someone picks a token, start on the one the treasury holds most of (by raw amount), if it holds any.
  useEffect(() => {
    if (picked || !balances) return;
    const held = tokensOn(network)
      .filter((t) => balances[t] > 0n)
      .sort((a, b) => (balances[b] > balances[a] ? 1 : -1));
    if (held[0]) setToken(held[0]);
    else if (!tokenOn(token, network)) setToken(tokensOn(network)[0]!);
  }, [balances, network, picked, token]);

  const today = Math.floor(Date.now() / 1000);
  // Starts "today" means now, as on /create: otherwise part would be accrued the moment it lands.
  const start = !startDate ? 0 : startDate === toInput(today) ? today + 600 : fromInput(startDate);
  const end = endDate ? fromInput(endDate) : 0;
  const span = end - start;
  const mainnet = network === "mainnet";

  const setRow = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const switchMode = (m: "pay" | "split") => {
    setMode(m);
    setRows((rs) =>
      m === "split" ? rs.slice(0, MAX_SPLIT).map((r, i, all) => ({ ...r, value: evenShares(all.length)[i]! })) : rs.map((r) => ({ ...r, value: "" })),
    );
  };

  const badAddr = rows.findIndex((r) => !looksLikeAddress(r.address, mainnet) || r.address === org.address);
  const amounts = rows.map((r) => tryRaw(r.value));
  const bps = rows.map((r) => percentToBps(r.value));
  const sumBps = bps.reduce<number>((a, b) => a + (b ?? 0), 0);
  const rawTotal = tryRaw(total);
  const sending = mode === "pay" ? amounts.reduce<bigint>((a, b) => a + (b ?? 0n), 0n) : (rawTotal ?? 0n);
  const has = balances?.[token] ?? null;
  const ticker = testTicker(token, network);
  const hasText = has === null ? "Reading the treasury…" : `Treasury has ${withUnit(amt(has, "headline"), ticker)}`;
  // prettier-ignore
  const problem =
    !tokenOn(token, network) ? `${TOKEN_INFO[token].name} isn't on ${NETWORKS[network].label}: pick another token.` :
    badAddr >= 0 ? `Recipient ${badAddr + 1} must be a ${NETWORKS[network].label} address, not the treasury's own.` :
    new Set(rows.map((r) => r.address)).size !== rows.length ? "A recipient appears twice." :
    mode === "pay" && amounts.some((a) => a === null || a === 0n) ? "Give each recipient an amount above zero." :
    mode === "split" && (rawTotal === null || rawTotal === 0n) ? "Enter the total to split." :
    mode === "split" && (bps.some((b) => b === null || b === 0) || sumBps !== 10_000) ? `The shares add up to ${bpsToPercent(sumBps)}%: they must add up to 100%.` :
    !startDate || !endDate || span <= 0 ? "The end date must be after the start." :
    cliffDays * DAY >= span ? "The cliff must end before the stream does." :
    has !== null && sending > has ? `That's ${withUnit(amt(sending, "headline"), ticker)}; the treasury has ${withUnit(amt(has, "headline"), ticker)}. Fund it from the Treasury tab, or send less.` :
    null;

  const submit = () => {
    if (problem) return;
    const times = { token, start, end, cliff: start + cliffDays * DAY };
    if (mode === "pay")
      onPropose({
        kind: "create",
        ...times,
        streams: rows.map((r, i) => ({
          recipient: r.address,
          amount: amounts[i]!,
          name: r.name.trim() || title.trim() || `${org.name} · ${token}`,
        })),
      });
    else
      onPropose({
        kind: "split",
        ...times,
        name: title.trim() || `${org.name} split`,
        total: rawTotal!,
        recipients: rows.map((r, i) => ({
          address: r.address,
          shareBps: bps[i]!,
        })),
      });
  };

  return (
    <section className={c.card}>
      <div className={c.cardHead}>
        <h2 className={c.cardTitle}>New stream from the treasury</h2>
        <span className={c.cardMeta}>Becomes a proposal: {org.threshold} admins sign</span>
      </div>
      <form
        className={c.form}
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className={f.segment} role="group" aria-label="Kind">
          <Button size="small" kind={mode === "pay" ? "ticket" : "outline"} aria-pressed={mode === "pay"} onClick={() => switchMode("pay")}>
            Pay people
          </Button>
          <Button size="small" kind={mode === "split" ? "ticket" : "outline"} aria-pressed={mode === "split"} onClick={() => switchMode("split")}>
            Split a total
          </Button>
        </div>

        <div className={c.field}>
          <span className="ah-label">Token</span>
          <TokenPicker
            network={network}
            value={token}
            onChange={(t) => {
              setPicked(true);
              setToken(t);
            }}
            balances={balances ?? undefined}
          />
        </div>

        {mode === "split" && (
          <label className={c.field}>
            <span className="ah-label">Total · split between the recipients</span>
            <span className={`${f.amountBox} ${c.amountBox}`}>
              <input className={f.amountInput} inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} placeholder="0" />
              <span className={`${f.amountUnit} ${f.amountUnitIcon}`}>
                <TokenIcon token={token} size={18} />
                {ticker}
              </span>
            </span>
            <span className={f.fieldFoot}>
              <span className={f.help}>{hasText}</span>
              {has !== null && has > 0n && (
                <button type="button" className={f.textAction} onClick={() => setTotal(plain(has))}>
                  Max
                </button>
              )}
            </span>
          </label>
        )}

        <div className={c.field}>
          <span className="ah-label">{mode === "pay" ? "Recipients · each with their own amount" : `Recipients · up to ${MAX_SPLIT}, shares in %`}</span>
          <div className={o.recipients}>
            {rows.map((r, i) => (
              <div key={i} className={o.recipient}>
                <div className={o.recipientHead}>
                  <span className={o.recipientNo}>Recipient {i + 1}</span>
                  {rows.length > 1 && (
                    <button
                      type="button"
                      className={c.splitRemove}
                      onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
                      aria-label={`Remove recipient ${i + 1}`}
                    >
                      ×
                    </button>
                  )}
                </div>
                <input
                  className={`${c.input} ${c.mono}`}
                  value={r.address}
                  onChange={(e) => setRow(i, { address: e.target.value.trim() })}
                  placeholder={mainnet ? "addr1…" : "addr_test1…"}
                  spellCheck={false}
                  aria-label={`Recipient ${i + 1} address`}
                />
                <span className={`${f.amountBox} ${c.amountBox} ${o.recipientAmount}`}>
                  <input
                    className={f.amountInput}
                    inputMode="decimal"
                    value={r.value}
                    placeholder="0"
                    onChange={(e) => setRow(i, { value: e.target.value })}
                    aria-label={mode === "pay" ? `Recipient ${i + 1} amount` : `Recipient ${i + 1} share`}
                  />
                  <span className={`${f.amountUnit} ${f.amountUnitIcon}`}>
                    {mode === "pay" ? (
                      <>
                        <TokenIcon token={token} size={18} />
                        {ticker}
                      </>
                    ) : (
                      "%"
                    )}
                  </span>
                </span>
                {mode === "split" && rawTotal !== null && bps[i] ? (
                  <span className={f.help}>= {withUnit(amt((rawTotal * BigInt(bps[i]!)) / 10_000n, "headline"), ticker)}</span>
                ) : null}
                {mode === "pay" && (
                  <input
                    className={c.input}
                    value={r.name}
                    onChange={(e) => setRow(i, { name: e.target.value })}
                    placeholder="Name on the NFT (optional)"
                    maxLength={50}
                    aria-label={`Recipient ${i + 1} stream name`}
                  />
                )}
              </div>
            ))}
          </div>
          <span className={f.fieldFoot}>
            <span className={f.help}>
              {mode === "split"
                ? `Shares total ${bpsToPercent(sumBps)}%`
                : `${rows.length} stream${rows.length > 1 ? "s" : ""}, one transaction · total ${withUnit(amt(sending, "headline"), ticker)} · ${hasText.replace("Treasury has", "treasury has")}`}
            </span>
            <span className={o.footActions}>
              {mode === "pay" && rows.length === 1 && has !== null && has > 0n && (
                <button type="button" className={f.textAction} onClick={() => setRow(0, { value: plain(has) })}>
                  Max
                </button>
              )}
              {(mode === "pay" ? rows.length < 20 : rows.length < MAX_SPLIT) && (
                <button
                  type="button"
                  className={f.textAction}
                  onClick={() =>
                    setRows((rs) => [
                      ...rs,
                      {
                        address: "",
                        value: mode === "split" ? "0" : "",
                        name: "",
                      },
                    ])
                  }
                >
                  Add recipient
                </button>
              )}
            </span>
          </span>
        </div>

        <div className={c.pair}>
          <label className={c.field}>
            <span className="ah-label">Start</span>
            <input type="date" className={c.input} value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </label>
          <label className={c.field}>
            <span className="ah-label">End</span>
            <input type="date" className={c.input} value={endDate} min={startDate} onChange={(e) => setEndDate(e.target.value)} />
          </label>
        </div>
        <p className={o.muted}>A stream starting today starts 10 minutes from now, so the admins have time to sign before any of it accrues.</p>

        <div className={c.field}>
          <LabelWithInfo text="Cliff" infoLabel="What is a cliff?" info={<CliffInfo />} />
          <div className={f.segment} role="group" aria-label="Cliff">
            {CLIFFS.map((d) => (
              <Button key={d} size="small" kind={cliffDays === d ? "ticket" : "outline"} aria-pressed={cliffDays === d} onClick={() => setCliffDays(d)}>
                {d === 0 ? "None" : `${d} days`}
              </Button>
            ))}
          </div>
        </div>

        <label className={c.field}>
          <span className="ah-label">{mode === "pay" ? "Default name" : "Name · on each NFT, with the share"}</span>
          <input
            className={c.input}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={mode === "pay" ? `${org.name} · ${token}` : `${org.name} split`}
            maxLength={40}
          />
        </label>

        {problem && (
          <span className={`${f.help} ${f.helpError}`} role="alert">
            <span className={f.swatch} aria-hidden="true" />
            {problem}
          </span>
        )}
        <Button type="submit" glyph="→" className={f.wide} busy={busy} disabled={Boolean(problem) || busy}>
          {busy ? "Building…" : "Build and review"}
        </Button>
      </form>
    </section>
  );
}
