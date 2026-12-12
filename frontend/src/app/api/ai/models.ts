import { createAnthropic } from "@ai-sdk/anthropic";
import type { LanguageModel } from "ai";

/**
 * The AI routes' providers, in order: Anthropic directly when ANTHROPIC_API_KEY is set; else Vercel AI Gateway
 * (AI_GATEWAY_API_KEY, or the Vercel OIDC token, automatic on Vercel and in .env.local via `vercel env pull`). Each
 * route falls back to its own deterministic answer when none is configured or all fail. Keys stay on the server.
 */

export const ANTHROPIC_MODEL = "claude-haiku-5-5";
export const GATEWAY_MODEL = "anthropic/claude-haiku-5.5";

/** Which models to try, in order, given the server's environment. */
export function models(): { id: string; model: LanguageModel }[] {
  const out: { id: string; model: LanguageModel }[] = [];
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (key) out.push({ id: ANTHROPIC_MODEL, model: createAnthropic({ apiKey: key })(ANTHROPIC_MODEL) });
  if (process.env.AI_GATEWAY_API_KEY?.trim() || process.env.VERCEL_OIDC_TOKEN?.trim() || process.env.VERCEL) {
    out.push({ id: GATEWAY_MODEL, model: GATEWAY_MODEL });
  }
  return out;
}

/** An error's message, short and one line, for logs and (in development) the response. */
export const why = (e: unknown) => (e instanceof Error ? `${e.name}: ${e.message}` : String(e)).replace(/\s+/g, " ").slice(0, 300);
