/**
 * Stream templates: common money agreements as ready-made terms for the Create form. Same contract, same validator:
 * a template only fills the form (name, token, amount, length, cliff), which the sender can still change.
 */
import type { StreamToken } from "./tokens";

export type TemplateGroup = "people" | "vesting" | "things";

export interface StreamTemplate {
  id: string;
  group: TemplateGroup;
  title: string;
  /** One line on what it is for. */
  pitch: string;
  /** Name written on the Stream NFT (60 bytes at most). */
  name: string;
  token: StreamToken;
  /** Whole tokens, as the form's amount field takes them. */
  amount: string;
  /** Stream length in days, from today. */
  days: number;
  /** Days before anything can be withdrawn; 0 for none. */
  cliffDays: number;
  /** The card's colour, from the landing's palette. */
  tint: string;
}

export const TEMPLATE_GROUPS: { id: TemplateGroup; title: string; blurb: string }[] = [
  { id: "people", title: "Pay people", blurb: "Salaries, grants and contractors, paid by the second instead of once a month." },
  { id: "vesting", title: "Vesting", blurb: "Tokens that unlock over years, with a cliff before the first claim." },
  { id: "things", title: "Pay for things", blurb: "Subscriptions, rent and allowances that flow while the service runs." },
];

export const TEMPLATES: StreamTemplate[] = [
  { id: "salary", group: "people", title: "Monthly salary", pitch: "A month's pay, earned every second. Cancel anytime, earned pay stays.", name: "Monthly salary", token: "USDCx", amount: "3000", days: 30, cliffDays: 0, tint: "#C8EBCF" },
  { id: "grant", group: "people", title: "12-week grant", pitch: "A builder grant over one quarter, with a first-week cliff before claims open.", name: "12-week grant", token: "USDM", amount: "6000", days: 84, cliffDays: 7, tint: "#9DC4F5" },
  { id: "freelance", group: "people", title: "Two-week contract", pitch: "A freelance sprint. The contractor sees pay land as the work happens.", name: "Two-week contract", token: "DJED", amount: "1500", days: 14, cliffDays: 0, tint: "#FFD0C9" },
  { id: "vest-4y", group: "vesting", title: "4-year vest, 1-year cliff", pitch: "The standard team vest: nothing for a year, then the first quarter at once and the rest every second.", name: "4-year vest · 1-year cliff", token: "USDM", amount: "48000", days: 1461, cliffDays: 365, tint: "#FBE74E" },
  { id: "advisor", group: "vesting", title: "Advisor, 2 years", pitch: "A two-year advisor allocation with a 6-month cliff.", name: "Advisor · 2 years · 6-month cliff", token: "USDCx", amount: "12000", days: 730, cliffDays: 182, tint: "#FFCADC" },
  { id: "subscription", group: "things", title: "Subscription", pitch: "Pay a service as you use it. Stop the stream and the payments stop.", name: "Monthly subscription", token: "USDM", amount: "15", days: 30, cliffDays: 0, tint: "#C8EBCF" },
  { id: "rent", group: "things", title: "Rent, 6 months", pitch: "A six-month lease paid by the second. The landlord withdraws whenever they like.", name: "Rent · 6 months", token: "USDCx", amount: "7200", days: 182, cliffDays: 0, tint: "#9DC4F5" },
  { id: "allowance", group: "things", title: "Weekly allowance", pitch: "A small weekly budget that tops up continuously.", name: "Weekly allowance", token: "iUSD", amount: "100", days: 7, cliffDays: 0, tint: "#FFD0C9" },
];

export const templateById = (id: string | null | undefined) => TEMPLATES.find((t) => t.id === id) ?? null;

/** "30 days", "12 weeks", "6 months", "4 years": the length the way people say it. */
export function spanLabel(days: number): string {
  if (days >= 365 && days % 365 <= 1) return `${Math.round(days / 365.25)} year${Math.round(days / 365.25) === 1 ? "" : "s"}`;
  if (days >= 180 && Math.abs(days / 30.4 - Math.round(days / 30.4)) < 0.1) return `${Math.round(days / 30.4)} months`;
  if (days % 7 === 0 && days >= 14 && days !== 28) return `${days / 7} weeks`;
  if (days === 7) return "1 week";
  return `${days} days`;
}
