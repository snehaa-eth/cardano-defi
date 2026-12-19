"use client";

import { ErrorToast } from "@/components/shell/ErrorToast";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState, type CSSProperties, useCallback } from "react";
import { SentenceFill } from "@/components/ai/SentenceFill";
import { Button } from "@/components/ahead/Button";
import btn from "@/components/ahead/Button.module.css";
import f from "@/components/form/Form.module.css";
import { TokenPicker } from "@/components/form/TokenPicker";
import r from "@/components/region/Region.module.css";
import { morphName, TemplateMorph } from "@/components/templates/TemplateMorph";
import { amt, looksLikeAddress, shortAddress, tryRaw, withUnit } from "@/lib/format";
import { NETWORKS } from "@/lib/networks";
import { mergeRows, newRowId, parseRecipientList } from "@/lib/batchRecipients";
import { readPayrollPrefill } from "@/lib/prefill";
import { useStore } from "@/lib/store";
import { BATCH_MAX, feeOn, nftLabel, type StreamToken } from "@/lib/stream";
import { TEMPLATES } from "@/lib/templates";
import { testTicker, TOKEN_INFO, tokenOn } from "@/lib/tokens";
import c from "./Create.module.css";

const DAY = 86_400;

interface Line {
  recipient: string;
  amount: string;
}

const EMPTY: Line = { recipient: "", amount: "1000" };

/**
 * Screen 6 · Batch Payroll. Up to five recipients, one approval: their stream UTxOs and Stream NFTs in one
 * transaction, each streaming its amount of the chosen stablecoin over 30 days from signing. Capped at 5 in v1.
 *
 * The token and lines can be pre-filled from the query string (lib/prefill: templates, the AI bar). useSearchParams
 * needs a Suspense boundary for a static prerender, so the form sits in one.
 */
export function PayrollView() {
  return (
    <Suspense
      fallback={
        <main className={`${r.page} ${c.page}`}>
          <PayrollHead />
        </main>
      }
    >
      <PayrollForm />
    </Suspense>
  );
}

/** The page header. `morph` names it after the template that opened it, so that template's card morphs into it. */
function PayrollHead({ morph }: { morph?: string | null }) {
  const { network } = useStore();
  return (
    <TemplateMorph name={morph}>
      <header className={`${r.head} ${c.head}`}>
        <div className={r.headText}>
          <span className={c.kickerPill}>
            <span className={c.liveDot} aria-hidden="true" />
            Batch payroll · Cardano {NETWORKS[network].label}
          </span>
          <h1 className={`${c.h1} ah-display`}>Payroll</h1>
          <p className={c.sub}>Pay up to {BATCH_MAX} people with one signature. Each gets their own stream.</p>
        </div>
        <div className={r.headEnd}>
          <Link href="/create" className={`${btn.button} ${btn.outline} ${c.headLink}`}>
            <span className={btn.label}>Single stream →</span>
          </Link>
        </div>
      </header>
    </TemplateMorph>
  );
}

function PayrollForm() {
  const query = useSearchParams().toString();
  const { me, balances, busy, create, openWallet, network, script, lastTx } = useStore();
  // The latest transaction, read after `create` resolves (the closure's copy would be the one before signing).
  const lastTxRef = useRef(lastTx);
  lastTxRef.current = lastTx;
  // Opened from the payroll template (its lines and amounts are in the query): the card morphs into the header.
  const fromTemplate = useMemo(() => {
    const p = readPayrollPrefill(new URLSearchParams(query));
    const tpl = TEMPLATES.find((t) => t.kind === "payroll");
    if (!tpl || tpl.kind !== "payroll" || !p.lines) return null;
    return p.lines.length === tpl.lines && p.lines.every((l) => l.amount === tpl.amount) ? tpl.id : null;
  }, [query]);
  const [lines, setLines] = useState<Line[]>([EMPTY]);
  const [token, setToken] = useState<StreamToken>("USDCx");
  const [made, setMade] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const clearError = useCallback(() => setError(null), []);
  // What a pre-fill just set: the token and/or the lines pulse mint once.
  const [pulse, setPulse] = useState<{ token: boolean; lines: boolean }>({ token: false, lines: false });
  const pulseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (pulseTimer.current) clearTimeout(pulseTimer.current);
    },
    [],
  );

  // Re-applied whenever the query string changes (the AI bar pushes a new /payroll?… while the page is open). Only what
  // the pre-fill carries changes; a line without a valid amount keeps the form's default. Nothing is submitted.
  useEffect(() => {
    if (!query) return;
    const p = readPayrollPrefill(new URLSearchParams(query));
    if (p.token !== undefined) setToken(p.token);
    if (p.lines !== undefined) setLines(p.lines.map((l) => ({ recipient: l.recipient.trim(), amount: l.amount || EMPTY.amount })));
    setMade(null);
    setError(null);
    setPulse({ token: p.token !== undefined, lines: p.lines !== undefined });
    if (pulseTimer.current) clearTimeout(pulseTimer.current);
    pulseTimer.current = setTimeout(() => setPulse({ token: false, lines: false }), 950);
  }, [query]);

  // Paste a list / upload a CSV (lib/batchRecipients): blank rows fill first, repeated addresses are skipped, the cap holds.
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [pasteNote, setPasteNote] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const addFromText = (text: string, source: string) => {
    const parsed = parseRecipientList(text);
    if (parsed.rows.length === 0) return setPasteNote(`No recipients found in ${source}. Put one per line: an address and an amount.`);
    const current = lines.map((l) => ({ id: newRowId(), address: l.recipient, amount: l.recipient.trim() ? l.amount : "" }));
    const m = mergeRows(current, parsed.rows);
    setLines(m.rows.map((r) => ({ recipient: r.address, amount: r.amount || EMPTY.amount })));
    const bits = [`Added ${m.added} ${m.added === 1 ? "recipient" : "recipients"} from ${source}.`];
    if (m.dropped) bits.push(`${m.dropped} didn't fit: a batch holds ${BATCH_MAX}.`);
    if (m.duplicates) bits.push(`${m.duplicates} already in the list.`);
    if (parsed.skipped.length) bits.push(`Skipped line ${parsed.skipped.map((x) => x.line).join(", ")} (${parsed.skipped[0]!.reason}).`);
    setPasteNote(bits.join(" "));
    if (m.added > 0) setPasteText("");
  };
  const readFile = (file: File | undefined) => {
    if (!file) return;
    if (file.size > 200_000) return setPasteNote("That file is too big for a payroll list.");
    void file.text().then((t) => addFromText(t, file.name));
  };

  const mainnet = network === "mainnet";
  const set = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const total = lines.reduce((a, l) => a + (tryRaw(l.amount) ?? 0n), 0n);
  const streamFee = feeOn(total);

  const problem =
    script === null
      ? "The stream contract isn't built (blueprint/plutus.json is missing)."
      : lines.length === 0
        ? "Add at least one recipient."
        : !tokenOn(token, network)
          ? `${TOKEN_INFO[token].name} is only on Preprod: pick another token.`
          : lines.some((l) => !looksLikeAddress(l.recipient, mainnet))
            ? `Every row needs a ${NETWORKS[network].label} wallet address (it starts with ${mainnet ? "addr1" : "addr_test1"}).`
            : lines.some((l) => !tryRaw(l.amount))
              ? "Every row needs an amount above zero."
              : new Set(lines.map((l) => l.recipient)).size !== lines.length
                ? "Each recipient can only be listed once."
                : total > balances[token]
                  ? `You don't have enough ${testTicker(token, network)}.`
                  : null;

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
    if (ids) {
      setMade(ids);
      // The celebration overlay listens for this (components/motion); the page keeps its own "streams created" card.
      const tx = lastTxRef.current;
      window.dispatchEvent(
        new CustomEvent("hf:streams-created", {
          detail: { ids, ...(tx && tx.label.startsWith("Create") ? { txHash: tx.hash } : {}), token, amount: amt(total, "headline") },
        }),
      );
    }
  };

  return (
    <main className={`${r.page} ${c.page}`}>
      <PayrollHead morph={fromTemplate ? morphName(fromTemplate) : null} />

      <section className={c.start} aria-label="Start">
        <SentenceFill kind="payroll" />
      </section>

      <div className={c.cols}>
        <div className={c.col}>
          <section className={c.card} aria-labelledby="payroll-recipients">
            <div className={c.cardHead}>
              <h2 id="payroll-recipients" className={c.cardTitle}>
                Recipients
              </h2>
              <span className={c.cardMeta}>
                {lines.length} of {BATCH_MAX}
              </span>
            </div>
            <div className={c.form}>
              <div className={`${c.field}${pulse.token ? ` ${c.pulse}` : ""}`}>
                <span className="ah-label">Token · for everyone</span>
                <TokenPicker network={network} value={token} onChange={setToken} balances={me ? balances : undefined} />
              </div>
              <div className={c.payHead} aria-hidden="true">
                <span>#</span>
                <span>Recipient address</span>
                <span>Amount</span>
                <span />
              </div>
              <div className={c.payRows}>
                {lines.map((l, i) => (
                  <div key={i} className={`${c.payRow}${pulse.lines ? ` ${c.pulse}` : ""}`} style={{ animationDelay: `${i * 60}ms` } as CSSProperties}>
                    <span className={c.payN}>{i + 1}</span>
                    <span className={c.addrCell}>
                      <input
                        className={`${c.input} ${c.mono}`}
                        value={l.recipient}
                        onChange={(e) => set(i, { recipient: e.target.value.trim() })}
                        placeholder={mainnet ? "addr1…" : "addr_test1…"}
                        spellCheck={false}
                        aria-label={`Recipient address ${i + 1}`}
                      />
                      {l.recipient && l.recipient === me && <span className={c.you}>You</span>}
                    </span>
                    <span className={c.amountCell}>
                      <input
                        className={c.input}
                        inputMode="decimal"
                        value={l.amount}
                        onChange={(e) => set(i, { amount: e.target.value })}
                        aria-label={`Amount ${i + 1}, ${token}`}
                      />
                      <span aria-hidden="true">{token}</span>
                    </span>
                    <button
                      type="button"
                      className={c.remove}
                      disabled={lines.length <= 1}
                      onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}
                      aria-label={`Remove row ${i + 1}`}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
              <div className={c.payFoot}>
                <Button size="small" kind="outline" glyph="+" disabled={lines.length >= BATCH_MAX} onClick={() => setLines((ls) => [...ls, EMPTY])}>
                  {lines.length >= BATCH_MAX ? `${BATCH_MAX} max` : "Add recipient"}
                </Button>
                <Button size="small" kind="outline" onClick={() => setPasteOpen((o) => !o)} aria-expanded={pasteOpen}>
                  {pasteOpen ? "Hide paste box" : "Paste list"}
                </Button>
                <Button size="small" kind="outline" onClick={() => fileRef.current?.click()}>
                  Upload CSV
                </Button>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".csv,.tsv,.txt,text/csv,text/plain"
                  hidden
                  onChange={(e) => {
                    readFile(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
                <span className={c.schedule}>Each stream: 30 days, from when you sign</span>
              </div>
              {pasteOpen && (
                <div className={c.paste}>
                  <textarea
                    className={c.pasteArea}
                    value={pasteText}
                    onChange={(e) => setPasteText(e.target.value)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      readFile(e.dataTransfer.files?.[0]);
                    }}
                    placeholder={mainnet ? "addr1… , 1200\naddr1… , 900" : "addr_test1… , 1200\naddr_test1… , 900"}
                    aria-label="Paste recipients: one address and amount per line"
                    spellCheck={false}
                  />
                  <div className={c.pasteFoot}>
                    <span className={c.small}>
                      One per line: address and amount, split by a comma, tab or space. Copy two columns from a sheet, or drop a CSV here.
                    </span>
                    <Button size="small" disabled={!pasteText.trim()} onClick={() => addFromText(pasteText, "the list")}>
                      Add to list
                    </Button>
                  </div>
                </div>
              )}
              {pasteNote && (
                <p className={c.pasteNote} role="status">
                  {pasteNote}
                </p>
              )}
              <p className={f.note}>v1 caps a batch at {BATCH_MAX}: 50 would exceed Cardano&apos;s tx size limit.</p>
            </div>
          </section>

          {made && (
            <section className={c.card} aria-label="Created">
              <div className={c.cardHead}>
                <h2 className={c.cardTitle}>{made.length} streams created</h2>
              </div>
              <div className={c.created}>
                {made.map((id) => (
                  <Link key={id} href={`/streams/${id}`}>
                    {nftLabel(id)} →
                  </Link>
                ))}
                <Link href="/admin">Pause or resume →</Link>
              </div>
            </section>
          )}
        </div>

        <aside className={`${c.col} ${c.side}`} aria-label="Summary">
          <section className={c.card}>
            <div className={c.cardHead}>
              <h2 className={c.cardTitle}>Summary</h2>
              <span className={c.cardMeta}>{NETWORKS[network].label}</span>
            </div>
            <div className={c.figure}>
              <span className={c.figureLabel}>Total deposit</span>
              <span className={`${c.figureValue} ah-display`}>
                {amt(total, "headline")}
                <span className={c.figureUnit}>{token}</span>
              </span>
              <span className={c.figureNote}>
                {lines.length} stream{lines.length === 1 ? "" : "s"} · each over 30 days
              </span>
            </div>
            <dl className={c.rows}>
              <div className={c.row}>
                <dt>Streams</dt>
                <dd>{lines.length}</dd>
              </div>
              <div className={c.row}>
                <dt>Each stream</dt>
                <dd>30 days</dd>
              </div>
              <div className={c.row}>
                <dt>Fee · 1%, when withdrawn</dt>
                <dd>{withUnit(amt(streamFee, "headline"), token)}</dd>
              </div>
              <div className={`${c.row} ${c.rowTotal}`}>
                <dt>Total deposit</dt>
                <dd>{withUnit(amt(total, "headline"), token)}</dd>
              </div>
            </dl>
            <ErrorToast error={error} clear={clearError} />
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
                {busy === "batch" ? "Waiting for your wallet…" : `Start ${lines.length} ${lines.length === 1 ? "stream" : "streams"}`}
              </Button>
            )}
          </section>
        </aside>
      </div>
    </main>
  );
}
