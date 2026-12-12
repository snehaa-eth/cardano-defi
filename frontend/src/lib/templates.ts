import { type CliffDays, createHref, payrollHref } from "./prefill.ts";
import type { StreamToken } from "./tokens.ts";

/**
 * Stream templates: presets for the common shapes of a stream (README: payroll, grants, vesting). A template only
 * fills the form through the shared prefill seam (./prefill); the recipient is always left for the user, and nothing
 * is signed until they review it. Dates are relative to the day the template is used.
 */

const DAY_MS = 86_400_000;

/** A date as the form's <input type="date"> reads it: the UTC day, like CreateView's own defaults. */
const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);

interface Base {
  id: string;
  name: string;
  /** One line: who it is for and what it does. */
  description: string;
  token: StreamToken;
  /** Whole tokens. For payroll, the amount per line. */
  amount: string;
  /** Length of each stream in days, from today. */
  days: number;
  cliff: CliffDays;
  /** What kind of stream it is; the card's chip and accent colour follow it. */
  category: TemplateCategory;
  /** A caveat about how the preset had to be adapted, shown as a footnote rather than in the description. */
  note?: string;
}

export type TemplateCategory = "Salary" | "Vesting" | "Grant" | "Contractor" | "Advisor" | "Payroll";

export interface CreateTemplate extends Base {
  kind: "create";
  /** The stream's name, which goes on the NFT. */
  title: string;
}

export interface PayrollTemplate extends Base {
  kind: "payroll";
  /** How many blank lines to open with, each at `amount`. */
  lines: number;
}

export type Template = CreateTemplate | PayrollTemplate;

export const TEMPLATES: Template[] = [
  {
    kind: "create",
    id: "salary",
    category: "Salary",
    name: "Monthly salary",
    title: "Monthly salary",
    description: "A month of pay that accrues every second and can be withdrawn any day.",
    token: "USDCx",
    amount: "5000",
    days: 30,
    cliff: 0,
  },
  {
    kind: "create",
    id: "vesting",
    category: "Vesting",
    name: "4-year vesting",
    title: "4-year vesting",
    description: "Tokens unlock linearly, second by second, over four years.",
    note: "A 1-year cliff isn't offered yet, so this uses the longest cliff the form allows: 30 days.",
    token: "DJED",
    amount: "48000",
    days: 1461,
    cliff: 30,
  },
  {
    kind: "create",
    id: "grant",
    category: "Grant",
    name: "12-week grant",
    title: "12-week grant",
    description: "A builder grant over 12 weeks, with a week's cliff before funds unlock.",
    token: "iUSD",
    amount: "12000",
    days: 84,
    cliff: 7,
  },
  {
    kind: "create",
    id: "sprint",
    category: "Contractor",
    name: "Contractor sprint",
    title: "2-week sprint",
    description: "Pay a contractor as the sprint happens. Cancel any time; what accrued stays theirs.",
    token: "USDM",
    amount: "3000",
    days: 14,
    cliff: 0,
  },
  {
    kind: "create",
    id: "advisor",
    category: "Advisor",
    name: "Advisor, 1 year",
    title: "Advisor · 1 year",
    description: "A year-long retainer. Nothing unlocks until the first month is done.",
    token: "USDM",
    amount: "24000",
    days: 365,
    cliff: 30,
  },
  {
    kind: "payroll",
    id: "team",
    category: "Payroll",
    name: "Team payroll",
    description: "Three salaries in one transaction, each over 30 days. Add up to five people.",
    token: "USDCx",
    amount: "4000",
    days: 30,
    cliff: 0,
    lines: 3,
  },
];

/** The dates a template fills in, if it were used at `now`. */
export const templateDates = (t: Template, now: number) => ({ start: ymd(now), end: ymd(now + t.days * DAY_MS) });

/**
 * Where a template sends the user: /create or /payroll with the form pre-filled. `now` is the time the user is on the
 * page, so the dates are relative to today; without it (before the page is on the client) no dates are sent and the
 * form keeps its own.
 */
export function templateHref(t: Template, now: number | null): string {
  if (t.kind === "create") {
    const dates = now === null ? {} : templateDates(t, now);
    return createHref({ title: t.title, token: t.token, amount: t.amount, cliff: t.cliff, ...dates });
  }
  // The payroll form always streams over 30 days from now. Its lines start with blank recipients: payrollHref drops
  // empty values, so build the same `r=&a=` pairs readPayrollPrefill reads, keeping the blank recipient.
  const q = new URLSearchParams(payrollHref({ token: t.token }).split("?")[1] ?? "");
  for (let i = 0; i < t.lines; i++) {
    q.append("r", "");
    q.append("a", t.amount);
  }
  return `/payroll?${q.toString()}`;
}

/** The approximate rate a template streams at: per day, or per month for streams of four months or more. */
export function templateRate(t: Template): { value: number; per: "day" | "month" } {
  const perDay = Number(t.amount) / t.days;
  return t.days >= 120 ? { value: perDay * 30.44, per: "month" } : { value: perDay, per: "day" };
}

/** A template's length, in words. */
export function templateLength(days: number): string {
  if (days >= 365) {
    const years = Math.round(days / 365.25);
    return years === 1 ? "1 year" : `${years} years`;
  }
  if (days % 7 === 0) return days === 7 ? "1 week" : `${days / 7} weeks`;
  return `${days} days`;
}

/**
 * What a template streams each second, in whole tokens: the contract's per-second rate for a deposit of `amount` over
 * `days` (raw 6-decimal units, divided and rounded down like lib/stream), so the tiles' "+0.001929 /s" is the real one.
 */
export function templatePerSecond(t: Template): number {
  const [whole = "0", frac = ""] = t.amount.split(".");
  const raw = BigInt(whole) * 1_000_000n + BigInt(frac.padEnd(6, "0").slice(0, 6));
  return Number(raw / BigInt(t.days * 86_400)) / 1_000_000;
}
