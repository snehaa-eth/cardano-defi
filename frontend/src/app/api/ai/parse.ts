import { CLIFF_OPTIONS, createHref, payrollHref, type CliffDays, type CreatePrefill, type PayrollPrefill } from "@/lib/prefill";
import { STREAM_TOKENS, TOKEN_INFO, type StreamToken } from "@/lib/tokens";

/**
 * The "type a sentence" box's server half, minus the model call: the shape the model fills, the checks its answer must
 * pass before it reaches a form (the same rules as lib/prefill.ts), and a regex parser for the common sentences when
 * no model is reachable. Nothing here signs or submits: the result is a link that fills /create or /payroll.
 */

export const MAX_INPUT = 500;
const MAX_LINES = 5;

/** What the model (or the fallback parser) returns, before validation. Nulls mean "not in the sentence". */
export interface Draft {
  kind: "create" | "payroll";
  title: string | null;
  recipient: string | null;
  token: string | null;
  amount: string | null;
  start: string | null;
  end: string | null;
  cliffDays: number | null;
  lines: { recipient: string; amount: string | null }[];
}

export interface FillResult {
  kind: "create" | "payroll";
  prefill: CreatePrefill | PayrollPrefill;
  href: string;
  /** Human-readable "what we filled", e.g. `Amount: 3000 USDM`. */
  filled: string[];
  /** Fields the sentence didn't give; the form keeps its default or the user types them. */
  missing: string[];
  /** Adjustments worth telling the user about (cliff snapped, extra lines dropped, unknown token…). */
  notes: string[];
}

// ---------- dates (YYYY-MM-DD, UTC, like the form's date inputs) ----------

const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const isDate = (v: string) => DATE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);
const toDate = (v: string) => new Date(`${v}T00:00:00Z`);
const fmt = (d: Date) => d.toISOString().slice(0, 10);
export function addDays(v: string, n: number): string {
  const d = toDate(v);
  d.setUTCDate(d.getUTCDate() + n);
  return fmt(d);
}
export function addMonths(v: string, n: number): string {
  const d = toDate(v);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return fmt(d);
}

// ---------- shared checks ----------

/** A Cardano Shelley address (bech32). Kept verbatim; the form itself says whether it's a usable testnet address. */
const ADDRESS = /\baddr(?:_test)?1[02-9ac-hj-np-z]{20,}\b/g;
export const findAddresses = (text: string) => Array.from(text.matchAll(ADDRESS), (m) => m[0]);

export function asToken(v: string | null | undefined): StreamToken | undefined {
  if (!v) return undefined;
  const t = v.trim().replace(/^t(?=usdm|usdcx|djed|iusd)/i, "").toLowerCase();
  return STREAM_TOKENS.find((s) => s.toLowerCase() === t);
}

/** A positive decimal as the form wants it: `3000`, `12.5`. Accepts `3,000`, `3k`, `$3000`. */
export function asAmount(v: string | null | undefined): string | undefined {
  if (!v) return undefined;
  let s = v.trim().replace(/^\$/, "").replace(/,/g, "").replace(/\s+/g, "");
  let mult = 1;
  if (/k$/i.test(s)) { mult = 1_000; s = s.slice(0, -1); }
  else if (/m$/i.test(s)) { mult = 1_000_000; s = s.slice(0, -1); }
  if (!/^\d+(\.\d+)?$/.test(s)) return undefined;
  if (mult !== 1) {
    const n = Number(s) * mult;
    if (!Number.isFinite(n)) return undefined;
    s = String(Math.round(n * 1e6) / 1e6);
  }
  s = s.replace(/^0+(?=\d)/, "");
  if (s.includes(".")) s = s.replace(/0+$/, "").replace(/\.$/, "");
  return Number(s) > 0 ? s : undefined;
}

/** The nearest allowed cliff; ties go to the shorter one. */
export function snapCliff(days: number): CliffDays {
  let best: CliffDays = 0;
  for (const c of CLIFF_OPTIONS) if (Math.abs(c - days) < Math.abs(best - days)) best = c;
  return best;
}

const unit = (t: StreamToken) =>
  TOKEN_INFO[t].issuer ? `${t} (${TOKEN_INFO[t].issuer}'s ${TOKEN_INFO[t].testName}, Preprod only)` : `${t} (${TOKEN_INFO[t].testName} on testnet)`;
const shortAddr = (a: string) => (a.length > 24 ? `${a.slice(0, 14)}…${a.slice(-6)}` : a);

/**
 * Turns a draft (from the model or the regex parser) into a safe prefill. Addresses must appear verbatim in the
 * sentence (a model may not invent or "fix" one); tokens, amounts, dates and the cliff follow lib/prefill.ts.
 */
export function validate(draft: Draft, text: string, today: string, asked?: "create" | "payroll"): FillResult {
  const notes: string[] = [];
  const said = new Set(findAddresses(text));
  const real = (a: string | null | undefined): string | undefined => {
    if (!a) return undefined;
    const t = a.trim();
    if (said.has(t)) return t;
    notes.push(`Ignored an address that isn't in your sentence (${shortAddr(t)}).`);
    return undefined;
  };

  const token = asToken(draft.token);
  if (draft.token && !token) notes.push(`"${draft.token}" isn't a streamable token; pick USDM, USDCx, DJED or iUSD.`);

  // Payroll if the model says so, if there are several recipients, or if the user is on /payroll and gave no single
  // stream shape. A single stream otherwise.
  const lines = draft.lines
    .map((l) => ({ recipient: real(l.recipient), amount: asAmount(l.amount) }))
    .filter((l): l is { recipient: string; amount: string | undefined } => !!l.recipient);
  const kind: "create" | "payroll" =
    lines.length >= 2 ? "payroll" : draft.kind === "payroll" || (asked === "payroll" && draft.kind !== "create") ? "payroll" : "create";

  if (kind === "payroll") {
    const all = lines.length ? lines : (() => {
      const r = real(draft.recipient);
      return r ? [{ recipient: r, amount: asAmount(draft.amount) }] : [];
    })();
    if (all.length > MAX_LINES) notes.push(`Payroll takes up to ${MAX_LINES} recipients; kept the first ${MAX_LINES} of ${all.length}.`);
    const kept = all.slice(0, MAX_LINES);
    // One amount for everyone ("pay A and B 500 each").
    const shared = asAmount(draft.amount);
    const out = kept.map((l) => ({ recipient: l.recipient, amount: l.amount ?? shared ?? "" }));
    const prefill: PayrollPrefill = { token, lines: out.length ? out : undefined };
    const filled: string[] = [];
    const missing: string[] = [];
    if (token) filled.push(`Token: ${unit(token)}`);
    else missing.push("token");
    out.forEach((l, i) => filled.push(`Line ${i + 1}: ${shortAddr(l.recipient)}${l.amount ? ` · ${l.amount}${token ? ` ${token}` : ""}` : ""}`));
    if (!out.length) missing.push("recipient addresses");
    const noAmt = out.filter((l) => !l.amount).length;
    if (noAmt) missing.push(noAmt === 1 && out.length === 1 ? "amount" : `amount for ${noAmt} line${noAmt > 1 ? "s" : ""}`);
    if (draft.start || draft.end || draft.cliffDays) notes.push("Payroll uses its own schedule; dates and cliff from the sentence weren't applied.");
    return { kind, prefill, href: payrollHref(prefill), filled, missing, notes };
  }

  const recipient = real(draft.recipient ?? lines[0]?.recipient ?? null);
  const amount = asAmount(draft.amount ?? lines[0]?.amount ?? null);
  if (draft.amount && !amount) notes.push(`Couldn't read "${draft.amount}" as an amount.`);
  let start = draft.start && isDate(draft.start) ? draft.start : undefined;
  let end = draft.end && isDate(draft.end) ? draft.end : undefined;
  if (start && start < today) { notes.push(`Start ${start} is in the past; used today.`); start = today; }
  if (end && !start) start = today;
  if (start && end && end <= start) { notes.push("The end date wasn't after the start, so it was left out."); end = undefined; }
  let cliff: CliffDays | undefined;
  if (draft.cliffDays != null && Number.isFinite(draft.cliffDays) && draft.cliffDays >= 0) {
    cliff = snapCliff(draft.cliffDays);
    if (cliff !== draft.cliffDays) notes.push(`Cliffs can be 0, 7 or 30 days; ${draft.cliffDays} days was set to ${cliff}.`);
  }
  const title = draft.title?.trim().slice(0, 60) || undefined;

  const prefill: CreatePrefill = { title, recipient, token, amount, start, end, cliff };
  const filled: string[] = [];
  const missing: string[] = [];
  if (title) filled.push(`Name: ${title}`);
  if (recipient) filled.push(`Recipient: ${shortAddr(recipient)}`);
  else missing.push("recipient address");
  if (amount) filled.push(`Amount: ${amount}${token ? ` ${token}` : ""}`);
  else missing.push("amount");
  if (token) filled.push(`Token: ${unit(token)}`);
  else missing.push("token");
  if (start) filled.push(`Start: ${start}`);
  if (end) filled.push(`End: ${end}`);
  else missing.push("end date or duration");
  if (cliff !== undefined) filled.push(`Cliff: ${cliff} days`);
  return { kind, prefill, href: createHref(prefill), filled, missing, notes };
}

// ---------- fallback: a deterministic parser for the common shapes ----------

const WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const num = (v: string) => WORDS[v.toLowerCase()] ?? Number(v);
const N = String.raw`(\d+|an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)`;
const UNIT = String.raw`(day|week|month|year)s?`;
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

function span(from: string, n: number, u: string): string {
  const k = u.toLowerCase();
  if (k.startsWith("day")) return addDays(from, n);
  if (k.startsWith("week")) return addDays(from, 7 * n);
  if (k.startsWith("month")) return addMonths(from, n);
  return addMonths(from, 12 * n);
}
const spanDays = (n: number, u: string) => (u.startsWith("day") ? n : u.startsWith("week") ? 7 * n : u.startsWith("month") ? 30 * n : 365 * n);

/** "Monday" is the next Monday after today; "today", "tomorrow", "next week/month" and ISO dates too. */
export function resolveStart(phrase: string, today: string): string | undefined {
  const p = phrase.toLowerCase().trim();
  if (isDate(p)) return p;
  if (p === "today" || p === "now") return today;
  if (p === "tomorrow") return addDays(today, 1);
  if (p === "next week") return addDays(today, 7);
  if (p === "next month") {
    const d = toDate(addMonths(today, 1));
    return fmt(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)));
  }
  const day = DAYS.indexOf(p.replace(/^(next|this|on)\s+/, ""));
  if (day >= 0) {
    const now = toDate(today).getUTCDay();
    return addDays(today, ((day - now + 7) % 7) || 7);
  }
  return undefined;
}

export function fallbackParse(text: string, today: string, asked?: "create" | "payroll"): Draft {
  const addrs = findAddresses(text);
  const tok = text.match(/\bt?(USDM|USDCx|DJED|iUSD)\b/i);
  const draft: Draft = { kind: "create", title: null, recipient: null, token: tok ? tok[1] : null, amount: null, start: null, end: null, cliffDays: null, lines: [] };

  // Cliff first, so its number isn't read as the duration or the amount.
  let rest = text;
  const cliff =
    rest.match(new RegExp(String.raw`${N}[\s-]*${UNIT}[\s-]*cliff`, "i")) ??
    rest.match(new RegExp(String.raw`cliff\s*(?:of|:)?\s*${N}[\s-]*${UNIT}`, "i"));
  if (cliff) {
    draft.cliffDays = spanDays(num(cliff[1]), cliff[2].toLowerCase());
    rest = rest.replace(cliff[0], " ");
  } else if (/\bno cliff\b/i.test(rest)) draft.cliffDays = 0;

  const startM = rest.match(/\b(?:starting|start(?:s|ing)? on|from|beginning|on)\s+(today|tomorrow|now|next week|next month|(?:next |this )?(?:sun|mon|tues|wednes|thurs|fri|satur)day|\d{4}-\d{2}-\d{2})\b/i);
  if (startM) {
    draft.start = resolveStart(startM[1], today) ?? null;
    rest = rest.replace(startM[0], " ");
  }
  const dur = rest.match(new RegExp(String.raw`\b(?:over|for|across|during|lasting)\s+(?:the\s+next\s+)?${N}\s*${UNIT}`, "i")) ?? rest.match(new RegExp(String.raw`\b${N}[\s-]*${UNIT}\s+(?:stream|vesting|long)`, "i"));
  if (dur) {
    const from = draft.start ?? today;
    draft.start = from;
    draft.end = span(from, num(dur[1]), dur[2]);
    rest = rest.replace(dur[0], " ");
  }
  const endM = rest.match(/\b(?:until|till|to|ending|ends?)\s+(\d{4}-\d{2}-\d{2})\b/i);
  if (endM && !draft.end) {
    draft.end = endM[1];
    rest = rest.replace(endM[0], " ");
  }

  // Payroll: each address with the number right after it (or right before it).
  const AMT = String.raw`\$?(\d[\d,]*(?:\.\d+)?k?)`;
  for (const a of addrs) {
    const esc = a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const after = rest.match(new RegExp(esc + String.raw`\s*[:=,\-–→]*\s*(?:gets\s+|receives\s+)?` + AMT + String.raw`(?![\w])`, "i"));
    const before = rest.match(new RegExp(AMT + String.raw`\s*(?:t?(?:USDM|USDCx|DJED|iUSD)\s*)?(?:to|for|→|->)\s*` + esc, "i"));
    draft.lines.push({ recipient: a, amount: after?.[1] ?? before?.[1] ?? null });
  }
  const noAddr = addrs.reduce((s, a) => s.split(a).join(" "), rest);
  const amtM =
    noAddr.match(new RegExp(AMT + String.raw`\s*t?(?:USDM|USDCx|DJED|iUSD)\b`, "i")) ??
    noAddr.match(new RegExp(String.raw`(?:^|[^\w.])` + AMT + String.raw`(?![\w.])`, "i"));
  const payroll = /\b(payroll|batch|each|salaries|team)\b/i.test(text) || addrs.length >= 2 || (asked === "payroll" && addrs.length !== 1);
  draft.kind = payroll ? "payroll" : "create";
  if (draft.kind === "create") {
    draft.recipient = addrs[0] ?? null;
    draft.amount = draft.lines[0]?.amount ?? amtM?.[1] ?? null;
    draft.lines = [];
  } else if (/\beach\b/i.test(text) || draft.lines.every((l) => !l.amount)) {
    draft.amount = amtM?.[1] ?? null;
  }
  const quoted = text.match(/["“]([^"”]{2,60})["”]/);
  if (quoted) draft.title = quoted[1];
  return draft;
}
