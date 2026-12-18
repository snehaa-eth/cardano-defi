import type { StreamToken } from "./stream";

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
  | { kind: "pause" | "resume" | "cancel" | "withdraw"; ids: string[] };

/** Bigints as strings, so the params can be stored as JSON and rebuilt later. */
export function jsonable(x: unknown): object {
  return JSON.parse(JSON.stringify(x, (_k, v) => (typeof v === "bigint" ? v.toString() : v))) as object;
}

/** The action a stored proposal's params describe, to rebuild it. */
export function actionFromParams(params: Record<string, unknown>): OrgAction {
  const p = params as Record<string, unknown> & { kind: OrgAction["kind"] };
  const known = ["create", "split", "pause", "resume", "cancel", "withdraw"];
  if (!known.includes(p.kind) || (["pause", "resume", "cancel", "withdraw"].includes(p.kind) && !Array.isArray(p.ids)))
    throw new Error("This proposal wasn't made in the app, so the app can't rebuild it. Propose the action again instead.");
  if (p.kind === "create") return { ...(p as unknown as Extract<OrgAction, { kind: "create" }>), streams: (p.streams as NewOrgStream[]).map((s) => ({ ...s, amount: BigInt(s.amount) })) };
  if (p.kind === "split") return { ...(p as unknown as Extract<OrgAction, { kind: "split" }>), total: BigInt(p.total as string) };
  return p as unknown as OrgAction;
}
