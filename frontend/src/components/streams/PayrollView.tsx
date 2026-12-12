"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { Button } from "@/components/ahead/Button";
import { Breakdown } from "@/components/modal/Modal";
import f from "@/components/form/Form.module.css";
import { TokenPicker } from "@/components/form/TokenPicker";
import r from "@/components/region/Region.module.css";
import { Panel } from "@/components/region/Region";
import { amt, shortAddress, tryRaw, withUnit } from "@/lib/format";
import { emptyRow, mergeRows, parseRecipientList, type RecipientRow, toStreamInputs, validateRows } from "@/lib/batchRecipients";
import { NETWORKS } from "@/lib/networks";
import { useStore } from "@/lib/store";
import { BATCH_MAX, feeOn, nftLabel, type StreamToken } from "@/lib/stream";
import { testTicker } from "@/lib/tokens";
import s from "./Streams.module.css";

const DAY = 86_400;
const PASTE_EXAMPLE = "addr_test1qx…, 1000\naddr_test1qy…  250.5\naddr_test1qz…\t500";

/**
 * Screen 6 · Batch Payroll. Up to five recipients, one approval: their stream UTxOs and Stream NFTs in one
 * transaction, each streaming its monthly amount of the chosen stablecoin over 30 days from now. Capped at 5 in v1.
 * Recipients are one array of rows, filled row by row or from a pasted list / CSV (lib/batchRecipients), with an
 * error under each field that needs fixing.
 */
export function PayrollView() {
  const { me, balances, busy, create, openWallet, network, script } = useStore();
  const [rows, setRows] = useState<RecipientRow[]>(() => [emptyRow("1000")]);
  const [token, setToken] = useState<StreamToken>("USDCx");
  const [made, setMade] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Errors show once a field has been left, or after a submit attempt: not while the first address is being typed.
  const [touched, setTouched] = useState<Set<string>>(() => new Set());
  const [tried, setTried] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [pasteNote, setPasteNote] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const label = NETWORKS[network].label;
  const set = (id: string, patch: Partial<RecipientRow>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const touch = (key: string) => setTouched((t) => (t.has(key) ? t : new Set(t).add(key)));
  const errors = useMemo(() => validateRows(rows, label), [rows, label]);
  const shown = (id: string, field: "address" | "amount") => {
    const msg = errors[id]?.[field];
    return msg && (tried || touched.has(`${id}:${field}`)) ? msg : undefined;
  };
  const badRows = rows.filter((r) => errors[r.id]).length;
  const inputs = badRows === 0 && rows.length > 0 ? toStreamInputs(rows) : null;
  const total = rows.reduce((a, r) => a + (errors[r.id]?.amount ? 0n : toRawSafe(r.amount)), 0n);
  const streamFee = feeOn(total);

  const problem =
    script === null ? "The stream contract isn't built (blueprint/plutus.json is missing)." :
    rows.length === 0 ? "Add at least one recipient." :
    badRows > 0 ? `${badRows === 1 ? "One row needs" : `${badRows} rows need`} fixing: see the message under the field.` :
    total > balances[token] ? `Not enough ${testTicker(token)} in the wallet.` : null;
  // The row count message waits until some field error is on screen, like the field errors themselves.
  const rowErrorsVisible = rows.some((r) => shown(r.id, "address") || shown(r.id, "amount"));
  const problemShown = problem && (badRows === 0 || rowErrorsVisible) ? problem : null;

  const addFromText = (text: string, source: string) => {
    const parsed = parseRecipientList(text);
    if (parsed.rows.length === 0) {
      setPasteNote(`No recipients found in ${source}. Put one per line: an address and an amount.`);
      return;
    }
    const m = mergeRows(rows, parsed.rows);
    setRows(m.rows);
    const bits = [`Added ${m.added} ${m.added === 1 ? "recipient" : "recipients"} from ${source}.`];
    if (m.dropped) bits.push(`${m.dropped} didn't fit: a batch holds ${BATCH_MAX}.`);
    if (m.duplicates) bits.push(`${m.duplicates} already in the list.`);
    if (parsed.skipped.length) bits.push(`Skipped line ${parsed.skipped.map((x) => x.line).join(", ")} (${parsed.skipped[0]!.reason}).`);
    setPasteNote(bits.join(" "));
    // Show what's wrong with the added rows straight away.
    setTouched((t) => {
      const n = new Set(t);
      m.rows.forEach((r) => (n.add(`${r.id}:address`), n.add(`${r.id}:amount`)));
      return n;
    });
    if (m.added > 0) setPasteText("");
  };

  const readFile = (file: File | undefined) => {
    if (!file) return;
    if (file.size > 200_000) return setPasteNote("That file is too big for a payroll list.");
    void file.text().then((t) => addFromText(t, file.name));
  };

  const submit = async () => {
    setTried(true);
    if (problem || !inputs) return;
    setError(null);
    setMade(null);
    const now = Math.floor(Date.now() / 1000);
    const ids = await create(
      inputs.map((x) => ({
        name: `Payroll · ${x.recipient === me ? "You" : shortAddress(x.recipient)}`,
        recipient: x.recipient,
        token,
        deposit: x.amount,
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

  const n = rows.length;
  return (
    <main className={r.page}>
      <header className={r.head}>
        <div className={r.headText}>
          <h1 className={`${r.title} ah-display`}>Batch payroll</h1>
        </div>
      </header>

      <div className={r.cols}>
        <div className={r.col}>
          <Panel index="01" title="Recipients" right={`${n}/${BATCH_MAX} · ${token} · 30d`}>
            <div className={f.form}>
              <div className={f.field}>
                <span className="ah-label">Token · every stream in the batch</span>
                <TokenPicker value={token} onChange={setToken} balances={me ? balances : undefined} />
              </div>
              <div className={s.pasteBar}>
                <Button size="small" kind="outline" glyph={pasteOpen ? undefined : "+"} onClick={() => setPasteOpen((o) => !o)} aria-expanded={pasteOpen}>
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
              </div>
              {pasteOpen && (
                <div className={s.paste}>
                  <textarea
                    className={`${s.input} ${s.pasteArea}`}
                    value={pasteText}
                    onChange={(e) => setPasteText(e.target.value)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      readFile(e.dataTransfer.files?.[0]);
                    }}
                    placeholder={PASTE_EXAMPLE}
                    spellCheck={false}
                    rows={5}
                    aria-label="Recipients, one per line: address and amount"
                  />
                  <div className={s.pasteFoot}>
                    <span className={f.note}>One per line: address and amount, split by a comma, tab or space. Copy two columns from a sheet, or drop a CSV here.</span>
                    <Button size="small" disabled={!pasteText.trim()} onClick={() => addFromText(pasteText, "the list")}>
                      Add to list
                    </Button>
                  </div>
                </div>
              )}
              {pasteNote && (
                <p className={s.pasteNote} role="status">
                  {pasteNote}
                </p>
              )}
              <div className={s.payHead} aria-hidden="true">
                <span />
                <span className="ah-label">Recipient address</span>
                <span />
                <span className="ah-label">Per month</span>
                <span />
              </div>
              <div className={s.payRows}>
                {rows.map((row, i) => {
                  const addrErr = shown(row.id, "address");
                  const amtErr = shown(row.id, "amount");
                  return (
                    <div key={row.id} className={s.payRow}>
                      <span className={s.payN}>{String(i + 1).padStart(2, "0")}</span>
                      <div className={s.payCell}>
                        <input
                          className={`${s.input} ${s.mono}`}
                          value={row.address}
                          onChange={(e) => set(row.id, { address: e.target.value.trim() })}
                          onBlur={() => touch(`${row.id}:address`)}
                          onPaste={(e) => {
                            // A multi-line paste into an address box is a list: add it as rows.
                            const text = e.clipboardData.getData("text");
                            if (/\n/.test(text.trim())) {
                              e.preventDefault();
                              addFromText(text, "the clipboard");
                            }
                          }}
                          placeholder="addr_test1…"
                          spellCheck={false}
                          aria-label={`Recipient address ${i + 1}`}
                          aria-invalid={addrErr ? true : undefined}
                          aria-describedby={addrErr ? `${row.id}-addr` : undefined}
                        />
                        {addrErr && <span id={`${row.id}-addr`} className={s.fieldError}>{addrErr}</span>}
                      </div>
                      <span className={s.payRole}>{row.address && row.address === me ? "You" : ""}</span>
                      <div className={s.payCell}>
                        <input
                          className={`${s.input} ${s.mono}`}
                          inputMode="decimal"
                          value={row.amount}
                          onChange={(e) => set(row.id, { amount: e.target.value })}
                          onBlur={() => touch(`${row.id}:amount`)}
                          placeholder="1000"
                          aria-label={`Amount per month ${i + 1}`}
                          aria-invalid={amtErr ? true : undefined}
                          aria-describedby={amtErr ? `${row.id}-amt` : undefined}
                        />
                        {amtErr && <span id={`${row.id}-amt`} className={s.fieldError}>{amtErr}</span>}
                      </div>
                      <button type="button" className={s.remove} onClick={() => setRows((rs) => rs.filter((x) => x.id !== row.id))} aria-label={`Remove row ${i + 1}`}>
                        <span className="ah-glyph">×</span>
                      </button>
                    </div>
                  );
                })}
              </div>
              <div className={s.pasteBar}>
                <Button size="small" kind="outline" glyph="+" disabled={n >= BATCH_MAX} onClick={() => setRows((rs) => [...rs, emptyRow()])}>
                  {n >= BATCH_MAX ? `${BATCH_MAX} max` : "Add recipient"}
                </Button>
                {n > 1 && (
                  <Button size="small" kind="outline" onClick={() => (setRows([emptyRow()]), setTried(false), setTouched(new Set()), setPasteNote(null))}>
                    Clear all
                  </Button>
                )}
              </div>
              <p className={f.note}>v1 caps a batch at {BATCH_MAX}: 50 would exceed Cardano&apos;s tx size limit.</p>
            </div>
          </Panel>

          {made && (
            <Panel index="03" title={`${made.length} stream${made.length === 1 ? "" : "s"} created`}>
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
                  ["Streams", String(n)],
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
              {problemShown && (
                <span className={`${f.help} ${f.helpError}`} role="alert">
                  <span className={f.swatch} aria-hidden="true" />
                  {problemShown}
                </span>
              )}
              {!me ? (
                <Button className={f.wide} onClick={openWallet}>
                  Connect wallet
                </Button>
              ) : (
                <Button glyph="→" className={f.wide} busy={busy === "batch"} disabled={script === null || n === 0 || busy !== null} onClick={() => void submit()}>
                  {busy === "batch" ? "Sign in wallet, then wait for a block…" : `Create ${n} Stream${n === 1 ? "" : "s"} in 1 Tx`}
                </Button>
              )}
            </div>
          </Panel>
        </div>
      </div>
    </main>
  );
}

/** Raw units of a valid amount (commas allowed), else 0. */
const toRawSafe = (a: string): bigint => tryRaw(a.replace(/,/g, "")) ?? 0n;
