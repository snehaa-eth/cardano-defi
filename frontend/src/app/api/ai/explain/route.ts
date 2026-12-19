import { limited } from "@/lib/rateLimit.server";
import { generateText } from "ai";
import { z } from "zod";
import { checkAnswer, type ExplainFacts, fallbackExplain } from "@/components/ai/explainFacts";
import { models, why } from "../models";

/**
 * POST /api/ai/explain {facts}: "Explain before you sign". The browser computes every number with the app's maths
 * (components/ai/explain.ts → lib/stream) and sends them; the model only writes two or three plain sentences around
 * them. Any answer holding a number that isn't in the facts is thrown away for the deterministic summary
 * (`source: "fallback"`). Nothing here signs, submits or touches a wallet; the review modal never waits on it to sign.
 */

const short = z.string().max(40);
const schema = z.object({
  token: z.string().max(12),
  amount: short,
  days: short,
  start: short,
  end: short,
  cliffDays: short,
  cliffEnds: short.nullable(),
  perDay: short,
  perSecond: short,
  feePercent: short,
  feeOnFull: short,
  recipientNet: short,
  recipientIsSender: z.boolean(),
  cancel: z
    .array(z.object({ at: short, day: short, recipientKeeps: short, senderGetsBack: short, inCliff: z.boolean() }))
    .max(4),
});

const instructions = `You explain a token stream to the person about to sign it, in Hyperfluid, a Cardano app that streams stablecoins per second. The user message is JSON with every number already computed.

How the stream works: the sender locks the amount now; it accrues to the recipient every second from start to end; the recipient can withdraw what has accrued at any time (nothing before the cliff ends), paying a fee on each withdrawal. The sender can cancel at any time: the recipient keeps what has accrued (cancel[].recipientKeeps) and the sender gets the rest back (cancel[].senderGetsBack). Cancelling never takes back accrued money.

Write 2 or 3 short, plain-English sentences addressed to the sender as "you" (if recipientIsSender is true, they are streaming to themselves). Cover: what is locked and how fast it streams, the fee on a full withdrawal, and what happens if they cancel 25% or 50% of the way through.

Strict rules:
- Use only numbers that appear in the JSON, copied exactly as written (same digits, commas and decimals), followed by the token where it is an amount.
- Never calculate, round, convert, add up or invent a number. Do not write any number that is not in the JSON (no years, counts or percentages of your own).
- Do not mention addresses, wallets, NFTs or blockchains. No markdown, no lists, no greeting.`;

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: Request) {
  const slow = limited(request, "ai-explain", 20, 60000);
  if (slow) return slow;
  let facts: ExplainFacts;
  try {
    const parsed = schema.safeParse((await request.json())?.facts);
    if (!parsed.success) return json({ error: "Send JSON: {\"facts\": {…}} as built by createFacts." }, 400);
    facts = parsed.data;
  } catch {
    return json({ error: "Send JSON: {\"facts\": {…}}." }, 400);
  }

  const failures: string[] = [];
  for (const { id, model } of models()) {
    try {
      const { text } = await generateText({
        model,
        instructions,
        prompt: JSON.stringify(facts),
        maxOutputTokens: 300,
        // Two or three sentences need no thinking, and thinking would spend the output budget and the 4 s.
        providerOptions: { anthropic: { thinking: { type: "disabled" } } },
        maxRetries: 0,
        // The review modal gives up at ~4 s; past that the answer would arrive to nobody.
        timeout: 3_800,
      });
      const answer = text.replace(/\s+/g, " ").trim();
      const problem = checkAnswer(answer, facts);
      if (!problem) return json({ source: "model", model: id, text: answer });
      failures.push(`${id}: rejected (${problem})`);
      console.warn(`[api/ai/explain] ${id} answer rejected: ${problem}`);
    } catch (e) {
      failures.push(`${id}: ${why(e)}`);
      console.warn(`[api/ai/explain] ${id} failed:`, why(e));
    }
  }

  return json({
    source: "fallback",
    text: fallbackExplain(facts),
    ...(process.env.NODE_ENV !== "production" && failures.length ? { errors: failures } : {}),
  });
}
