import { answer, ApiError, bodyOf, change, hashSecret, memberBySecret, newId, publicTeam, readMember, text, view } from "@/lib/teams.server";
import type { RequestKind, RequestRecord } from "@/lib/teams";

type Ctx = { params: Promise<{ id: string }> };
const KINDS: readonly RequestKind[] = ["create", "pause", "resume", "cancel", "send"];
const MAX_MEMBERS = 40;

/** A team and its requests, newest first. Anyone with the link can read it. */
export const GET = (_: Request, ctx: Ctx) =>
  answer(async () => {
    const { id } = await ctx.params;
    const db = await view();
    const team = db.teams[id];
    if (!team) throw new ApiError(404, "We can't find this team. Ask for the link again.");
    const requests = Object.values(db.requests).filter((r) => r.teamId === id).sort((a, b) => b.createdAt - a.createdAt).slice(0, 50);
    return { team: publicTeam(team), requests };
  });

export const POST = (req: Request, ctx: Ctx) =>
  answer(async () => {
    const { id } = await ctx.params;
    const b = await bodyOf(req);
    const member = b.action === "join" ? await readMember(b.member) : null;
    const signed = b.action === "ask" ? await signedTx((b.request as { tx?: unknown } | undefined)?.tx) : null;

    return change((db) => {
      const team = db.teams[id];
      if (!team) throw new ApiError(404, "We can't find this team. Ask for the link again.");
      const owner = () => {
        if (memberBySecret(team, b.secret) !== team.members[0]!.keyHash) throw new ApiError(403, `Only ${team.members[0]!.name} can do this.`);
      };
      const open = () => {
        if (team.required !== null) throw new ApiError(409, "This team is already set up, so its members can't change.");
      };

      switch (b.action) {
        case "join": {
          open();
          if (team.members.some((m) => m.keyHash === member!.keyHash)) throw new ApiError(409, "This wallet is already in the team.");
          if (team.members.length >= MAX_MEMBERS) throw new ApiError(409, `A team can have up to ${MAX_MEMBERS} people.`);
          const secret = newId() + newId();
          team.members.push(member!);
          team.secrets[member!.keyHash] = hashSecret(secret);
          return { team: publicTeam(team), secret };
        }
        case "remove": {
          owner();
          open();
          if (b.keyHash === team.members[0]!.keyHash) throw new ApiError(400, "You can't remove yourself.");
          team.members = team.members.filter((m) => m.keyHash !== b.keyHash);
          delete team.secrets[String(b.keyHash)];
          return { team: publicTeam(team) };
        }
        case "finish": {
          owner();
          open();
          // The list the owner checked must be the list that is locked.
          const seen = Array.isArray(b.keyHashes) ? b.keyHashes : [];
          if (seen.length !== team.members.length || !team.members.every((m) => seen.includes(m.keyHash))) throw new ApiError(409, "Someone just joined or left. Check the list again.");
          const n = Number(b.required);
          if (team.members.length < 2) throw new ApiError(400, "Add at least one more person.");
          if (!Number.isInteger(n) || n < 1 || n > team.members.length) throw new ApiError(400, "Pick how many must approve.");
          team.required = n;
          return { team: publicTeam(team) };
        }
        case "ask": {
          if (team.required === null) throw new ApiError(409, "Finish setting up the team first.");
          const r = (b.request ?? {}) as Record<string, unknown>;
          const by = String(r.by);
          const approvals = signed!.keys.filter((k) => team.members.some((m) => m.keyHash === k));
          // The requester's own approval is the proof that a member is asking.
          if (!approvals.includes(by)) throw new ApiError(403, "Only a member can ask.");
          if (!KINDS.includes(r.kind as RequestKind)) throw new ApiError(400, "Unknown request.");
          if (typeof r.deadline !== "number" || !Number.isFinite(r.deadline)) throw new ApiError(400, "The deadline is missing.");
          const strings = (v: unknown, max: number) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.length <= 80).slice(0, max) : []);
          const request: RequestRecord = {
            id: newId(),
            teamId: id,
            kind: r.kind as RequestKind,
            title: text(r.title, 80, "The title"),
            by,
            tx: signed!.tx,
            txHash: signed!.hash,
            deadline: r.deadline,
            uses: strings(r.uses, 200),
            streamIds: strings(r.streamIds, 20),
            signed: approvals,
            declined: [],
            closed: false,
            createdAt: Date.now(),
          };
          db.requests[request.id] = request;
          return { request };
        }
        default:
          throw new ApiError(400, "Unknown action.");
      }
    });
  });

/** The transaction given, its hash and the keys whose signatures on it verify. */
async function signedTx(tx: unknown): Promise<{ tx: string; hash: string; keys: string[] }> {
  if (typeof tx !== "string" || !/^[0-9a-f]{100,33000}$/.test(tx)) throw new ApiError(400, "The transaction is missing.");
  const { resolveTxHash, signedKeyHashes } = await import("@meshsdk/core");
  try {
    return { tx, hash: resolveTxHash(tx), keys: await signedKeyHashes(tx) };
  } catch {
    throw new ApiError(400, "That transaction can't be read.");
  }
}
