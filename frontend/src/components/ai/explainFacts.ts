import { amt, dayMonthYear } from "../../lib/format.ts";
import { applyCancel, feeOn, ratePerDayRaw, type Stream } from "../../lib/stream.ts";

/**
 * "Explain before you sign": the numbers a plain-English summary of a stream may use, and the checks on it.
 *
 * The browser computes every number here with the app's own maths (lib/stream: the accrual, the 1% fee, the cancel
 * rule) and sends them to /api/ai/explain. The model only writes sentences around them; the server rejects an answer
 * holding any number that isn't in these facts and sends `fallbackExplain` instead. Nothing here signs anything.
 * No runtime imports beyond lib/ siblings, so node --test runs it as is.
 */

export interface CancelPoint {
  /** How far through the stream: "25%". */
  at: string;
  /** The day of the stream that is. */
  day: string;
  /** What the recipient keeps (accrued by then, nothing inside the cliff). */
  recipientKeeps: string;
  /** What returns to the sender: the unstreamed rest. */
  senderGetsBack: string;
  /** Still inside the cliff then. */
  inCliff: boolean;
}

export interface ExplainFacts {
  token: string;
  /** The deposit, e.g. "5,000.00". */
  amount: string;
  days: string;
  start: string;
  end: string;
  /** "0" for no cliff. */
  cliffDays: string;
  cliffEnds: string | null;
  perDay: string;
  perSecond: string;
  feePercent: string;
  /** The fee if the recipient withdraws everything. */
  feeOnFull: string;
  /** What the recipient receives after that fee. */
  recipientNet: string;
  recipientIsSender: boolean;
  cancel: CancelPoint[];
}

const DAY = 86_400;

/** The facts for a stream about to be created (`s` is the form's preview stream). */
export function createFacts(s: Stream): ExplainFacts {
  const span = s.end - s.start;
  const days = Math.max(1, Math.round(span / DAY));
  const fee = feeOn(s.deposit);
  const cliffDays = Math.max(0, Math.round((s.cliff - s.start) / DAY));
  const cancel = [0.25, 0.5].map((share): CancelPoint => {
    const t = s.start + span * share;
    // The validator's cancel: the schedule ends at t; the recipient keeps what accrued (nothing before the cliff).
    const after = applyCancel(s, t, "");
    const refund = after.events[after.events.length - 1]?.amount ?? 0n;
    const keeps = s.deposit - refund;
    return {
      at: `${share * 100}%`,
      day: String(Math.max(1, Math.floor((t - s.start) / DAY) + 1)),
      recipientKeeps: amt(keeps, "headline"),
      senderGetsBack: amt(refund, "headline"),
      inCliff: t < s.cliff,
    };
  });
  return {
    token: s.token,
    amount: amt(s.deposit, "headline"),
    days: String(days),
    start: dayMonthYear(s.start),
    end: dayMonthYear(s.end),
    cliffDays: String(cliffDays),
    cliffEnds: cliffDays > 0 ? dayMonthYear(s.cliff) : null,
    perDay: amt(ratePerDayRaw(s, s.start), "headline"),
    perSecond: amt(span > 0 ? s.deposit / BigInt(span) : 0n, "exact"),
    feePercent: "1%",
    feeOnFull: amt(fee, "headline"),
    recipientNet: amt(s.deposit - fee, "headline"),
    recipientIsSender: s.recipient !== "" && s.recipient === s.sender,
    cancel,
  };
}

/** The deterministic summary: shown when no model is reachable, it times out, or its answer fails the number check. */
export function fallbackExplain(f: ExplainFacts): string {
  const who = f.recipientIsSender ? "you" : "the recipient";
  const Who = f.recipientIsSender ? "You" : "The recipient";
  const cliff = f.cliffDays !== "0" && f.cliffEnds ? `, though nothing can be withdrawn until the ${f.cliffDays}-day cliff ends on ${f.cliffEnds}` : "";
  const [a, b] = f.cancel;
  const cancel =
    a && b
      ? ` If you cancel ${a.at} of the way in, ${who} ${f.recipientIsSender ? "keep" : "keeps"} ${a.recipientKeeps} ${f.token} and ${a.senderGetsBack} ${f.token} comes back to you; at ${b.at}, it's ${b.recipientKeeps} ${f.token} kept and ${b.senderGetsBack} ${f.token} back.`
      : "";
  return (
    `You lock ${f.amount} ${f.token} now and it streams to ${who} over ${f.days} days, about ${f.perDay} ${f.token} a day (${f.perSecond} every second)${cliff}. ` +
    `${Who} ${f.recipientIsSender ? "pay" : "pays"} a ${f.feePercent} fee when withdrawing, so taking everything costs ${f.feeOnFull} ${f.token} and leaves ${f.recipientNet} ${f.token}.` +
    cancel
  );
}

/** Every number written in `text` ("5,000.00", "25", "0.001929"), as numbers. Digits inside words (e.g. "addr_test1") count too. */
export function numbersIn(text: string): number[] {
  return (text.match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => Number(n.replace(/,/g, ""))).filter((n) => Number.isFinite(n));
}

/** All the numbers in the facts, the only ones an answer may use. */
export function factNumbers(f: ExplainFacts): Set<number> {
  const out = new Set<number>();
  const walk = (v: unknown) => {
    if (typeof v === "string") for (const n of numbersIn(v)) out.add(n);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(f);
  return out;
}

/** Why a model's answer can't be shown, or null when it can: every number in it must be one of the facts'. */
export function checkAnswer(answer: string, f: ExplainFacts): string | null {
  const text = answer.trim();
  if (!text) return "empty";
  if (text.length > 700) return "too long";
  const allowed = factNumbers(f);
  const stray = numbersIn(text).filter((n) => !allowed.has(n));
  return stray.length ? `numbers not in the facts: ${stray.join(", ")}` : null;
}
