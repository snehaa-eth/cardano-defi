import { createAnthropic } from "@ai-sdk/anthropic";
import { generateText, Output, type LanguageModel } from "ai";
import { z } from "zod";
import { STREAM_TOKENS } from "@/lib/tokens";
import { fallbackParse, isDate, MAX_INPUT, validate, type Draft } from "./parse";

/**
 * POST /api/ai {text, kind?: "create" | "payroll", today: "YYYY-MM-DD"}: turns a sentence ("Pay addr_test1… 3000 tUSDM
 * over 6 months with a 30-day cliff starting Monday") into form fields and a link to /create or /payroll that fills
 * them. It never signs, submits or touches a wallet; the user reviews the form and signs as usual.
 *
 * Providers, in order: Anthropic directly when ANTHROPIC_API_KEY is set; else Vercel AI Gateway (AI_GATEWAY_API_KEY,
 * or the Vercel OIDC token, automatic on Vercel and in .env.local via `vercel env pull`); else, or if they fail, a
 * regex parser for the common shapes (`source: "fallback"`). Keys stay on the server.
 */

const ANTHROPIC_MODEL = "claude-haiku-5-5";
const GATEWAY_MODEL = "anthropic/claude-haiku-5.5";

const schema = z.object({
  kind: z.enum(["create", "payroll"]).describe("payroll for several recipients or when the user says payroll/batch; create for one stream"),
  title: z.string().nullable().describe("A short name for the stream if the sentence gives one (e.g. 'Alice salary'), else null"),
  recipient: z.string().nullable().describe("The single recipient's Cardano address, copied character for character, or null"),
  token: z.enum(STREAM_TOKENS).nullable().describe("The token, without any leading t (tUSDM is USDM), or null if not stated"),
  amount: z.string().nullable().describe("Total amount as a plain decimal like 3000 or 12.5 (for payroll: an amount shared by every line, e.g. '500 each'), or null"),
  start: z.string().nullable().describe("Start date YYYY-MM-DD, or null"),
  end: z.string().nullable().describe("End date YYYY-MM-DD, or null"),
  cliffDays: z.number().nullable().describe("Cliff length in days (a month is 30 days, a week 7), or null if not stated"),
  lines: z
    .array(z.object({ recipient: z.string(), amount: z.string().nullable() }))
    .describe("Payroll lines in order: each address with its own amount. Empty for a single stream"),
});

const instructions = (today: string, asked?: string) => `You turn one sentence into the fields of a token-stream form for Hyperfluid, a Cardano app that streams stablecoins per second. Today is ${today} (${new Date(`${today}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" })}).${asked ? ` The user is on the ${asked === "payroll" ? "batch payroll" : "single stream"} page.` : ""}

Rules:
- Copy Cardano addresses (addr1… / addr_test1…) exactly as written. Never invent, shorten, complete or correct one. If no address is given, recipient is null and lines is empty.
- Tokens: USDM, USDCx, DJED, iUSD only. "tUSDM" means USDM. Anything else (ADA, USDT, …) gives null.
- Amounts are plain positive decimals with no separators: "3k" is 3000, "$1,200" is 1200.
- Dates are YYYY-MM-DD resolved against today. A weekday name ("Monday") means the next such day after today. "Next month" alone as a start is the 1st of next month. A duration ("over 6 months", "for 2 weeks") sets end = start + duration, with start = today if no start is given.
- Cliff: report the number of days the user asked for (a 1-month cliff is 30). Do not round it yourself.
- Several recipients, or the words payroll/batch/team: kind = payroll, one entry in lines per address with its own amount. Otherwise kind = create.
- Leave anything not stated as null. Do not guess.`;

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** Which models to try, in order, given the server's environment. */
function models(): { id: string; model: LanguageModel }[] {
  const out: { id: string; model: LanguageModel }[] = [];
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (key) out.push({ id: ANTHROPIC_MODEL, model: createAnthropic({ apiKey: key })(ANTHROPIC_MODEL) });
  if (process.env.AI_GATEWAY_API_KEY?.trim() || process.env.VERCEL_OIDC_TOKEN?.trim() || process.env.VERCEL) {
    out.push({ id: GATEWAY_MODEL, model: GATEWAY_MODEL });
  }
  return out;
}

/** An error's message, short and one line, for logs and (in development) the response. */
const why = (e: unknown) => (e instanceof Error ? `${e.name}: ${e.message}` : String(e)).replace(/\s+/g, " ").slice(0, 300);

export async function POST(request: Request) {
  let body: { text?: unknown; kind?: unknown; today?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ error: "Send JSON: {\"text\": \"…\", \"today\": \"YYYY-MM-DD\"}." }, 400);
  }
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text) return json({ error: "Type a sentence describing the stream first." }, 400);
  if (text.length > MAX_INPUT) return json({ error: `That's ${text.length} characters; keep it under ${MAX_INPUT}.` }, 413);
  const asked = body.kind === "create" || body.kind === "payroll" ? body.kind : undefined;
  const today = typeof body.today === "string" && isDate(body.today) ? body.today : new Date().toISOString().slice(0, 10);

  const failures: string[] = [];
  for (const { id, model } of models()) {
    try {
      const { output } = await generateText({
        model,
        instructions: instructions(today, asked),
        prompt: text,
        output: Output.object({ schema }),
        temperature: 0,
        maxRetries: 1,
        timeout: 15_000,
      });
      const result = validate(output as Draft, text, today, asked);
      return json({ source: "model", model: id, ...result });
    } catch (e) {
      failures.push(`${id}: ${why(e)}`);
      console.warn(`[api/ai] ${id} failed, trying the next option:`, why(e));
    }
  }

  const result = validate(fallbackParse(text, today, asked), text, today, asked);
  const reason = failures.length ? "The AI model was unavailable, so a simple parser read your sentence." : "No AI model is configured, so a simple parser read your sentence.";
  return json({
    source: "fallback",
    ...result,
    fallbackReason: reason,
    // The provider's own message helps while developing; it isn't shown in production.
    ...(process.env.NODE_ENV !== "production" && failures.length ? { errors: failures } : {}),
  });
}
