import { STREAM_TOKENS, type StreamToken } from "@/lib/tokens";

/**
 * The shared seam between features that pre-fill a form (templates, the AI "type a sentence" box) and the forms that
 * read it (/create and /payroll). A filler builds a URL with `createHref` / `payrollHref`; the form reads the query
 * string with `readCreatePrefill` / `readPayrollPrefill` and re-applies it whenever the query string changes.
 *
 * Every field is optional: a form keeps its own default for anything missing. Nothing here signs or submits.
 */

export const CLIFF_OPTIONS = [0, 7, 30] as const;
export type CliffDays = (typeof CLIFF_OPTIONS)[number];

/** /create: one stream. Dates are YYYY-MM-DD (the form's <input type="date"> format). */
export interface CreatePrefill {
  title?: string;
  recipient?: string;
  token?: StreamToken;
  amount?: string;
  start?: string;
  end?: string;
  cliff?: CliffDays;
}

/** /payroll: up to five lines of one token. */
export interface PayrollPrefill {
  token?: StreamToken;
  lines?: { recipient: string; amount: string }[];
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const AMOUNT = /^\d+(\.\d+)?$/;

const asToken = (v: string | null): StreamToken | undefined =>
  STREAM_TOKENS.find((t) => t.toLowerCase() === (v ?? "").replace(/^t/i, "").toLowerCase());
const asCliff = (v: string | null): CliffDays | undefined =>
  CLIFF_OPTIONS.find((c) => String(c) === v);
const asDate = (v: string | null) => (v && DATE.test(v) ? v : undefined);
const asAmount = (v: string | null) => (v && AMOUNT.test(v) ? v : undefined);
const asText = (v: string | null, max: number) => (v ? v.slice(0, max) : undefined);

export function readCreatePrefill(q: URLSearchParams): CreatePrefill {
  return {
    title: asText(q.get("title"), 64),
    recipient: asText(q.get("recipient"), 120),
    token: asToken(q.get("token")),
    amount: asAmount(q.get("amount")),
    start: asDate(q.get("start")),
    end: asDate(q.get("end")),
    cliff: asCliff(q.get("cliff")),
  };
}

/** Payroll lines travel as `r=<recipient>&a=<amount>` pairs, in order. */
export function readPayrollPrefill(q: URLSearchParams): PayrollPrefill {
  const rs = q.getAll("r");
  const as = q.getAll("a");
  const lines = rs
    .map((r, i) => ({ recipient: r.slice(0, 120), amount: asAmount(as[i] ?? null) ?? "" }))
    .slice(0, 5);
  return { token: asToken(q.get("token")), lines: lines.length ? lines : undefined };
}

const query = (pairs: [string, string | number | undefined][]) => {
  const q = new URLSearchParams();
  for (const [k, v] of pairs) if (v !== undefined && v !== "") q.append(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : "";
};

export const createHref = (p: CreatePrefill) =>
  "/create" +
  query([
    ["title", p.title],
    ["recipient", p.recipient],
    ["token", p.token],
    ["amount", p.amount],
    ["start", p.start],
    ["end", p.end],
    ["cliff", p.cliff],
  ]);

export const payrollHref = (p: PayrollPrefill) =>
  "/payroll" +
  query([["token", p.token], ...(p.lines ?? []).flatMap((l): [string, string][] => [["r", l.recipient], ["a", l.amount]])]);
