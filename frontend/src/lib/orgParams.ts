import type { StreamToken, Token } from "./stream";

/**
 * An org action as a proposal stores it: plain JSON (bigints as strings), so an expired or stale proposal can be built
 * again from its parameters. Kept free of chain code so it can be tested on its own.
 */

export type NewOrgStream = { recipient: string; amount: bigint; name: string };

export type OrgAction =
  | { kind: "create"; token: StreamToken; start: number; end: number; cliff: number; streams: NewOrgStream[] }
  | {
      kind: "split";
      token: StreamToken;
      start: number;
      end: number;
      cliff: number;
      name: string;
      total: bigint;
      recipients: { address: string; shareBps: number }[];
    }
  | { kind: "pause" | "resume" | "cancel" | "withdraw"; ids: string[] }
  /** Money out of the treasury to one address: ada, or a token with the little ada its output needs. */
  | { kind: "transfer"; to: string; token: Token; amount: bigint }
  /**
   * New admins or threshold: a new treasury, since the script is the address. Everything moves there, and the streams
   * the old treasury sends (`ids`) are handed to the new one in the same transaction, so the new admins control them.
   * `keep` is lovelace left behind; the app sets it to 0 (a stream that can't be handed over is refused instead).
   */
  | { kind: "migrate"; admins: { address: string; label?: string }[]; threshold: number; keep: bigint; ids?: string[] };

/** Bigints as strings, so the params can be stored as JSON and rebuilt later. */
export function jsonable(x: unknown): object {
  return JSON.parse(JSON.stringify(x, (_k, v) => (typeof v === "bigint" ? v.toString() : v))) as object;
}

/** The action a stored proposal's params describe, to rebuild it. */
export function actionFromParams(params: Record<string, unknown>): OrgAction {
  const p = params as Record<string, unknown> & { kind: OrgAction["kind"] };
  const known = ["create", "split", "pause", "resume", "cancel", "withdraw", "transfer", "migrate"];
  if (!known.includes(p.kind) || (["pause", "resume", "cancel", "withdraw"].includes(p.kind) && !Array.isArray(p.ids)))
    throw new Error("This proposal wasn't made in the app, so the app can't rebuild it. Propose the action again instead.");
  if (p.kind === "create") return { ...(p as unknown as Extract<OrgAction, { kind: "create" }>), streams: (p.streams as NewOrgStream[]).map((s) => ({ ...s, amount: BigInt(s.amount) })) };
  if (p.kind === "split") return { ...(p as unknown as Extract<OrgAction, { kind: "split" }>), total: BigInt(p.total as string) };
  if (p.kind === "transfer") return { ...(p as unknown as Extract<OrgAction, { kind: "transfer" }>), amount: BigInt(p.amount as string) };
  if (p.kind === "migrate") return { ...(p as unknown as Extract<OrgAction, { kind: "migrate" }>), keep: BigInt(p.keep as string) };
  return p as unknown as OrgAction;
}
