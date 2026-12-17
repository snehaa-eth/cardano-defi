import { answer, ApiError, bodyOf, change, memberBySecret, publicTeam, view, type Db } from "@/lib/teams.server";

type Ctx = { params: Promise<{ id: string }> };

function find(db: Db, id: string) {
  const request = db.requests[id];
  const team = request && db.teams[request.teamId];
  if (!request || !team) throw new ApiError(404, "We can't find this request. Ask for the link again.");
  return { request, team };
}

export const GET = (_: Request, ctx: Ctx) =>
  answer(async () => {
    const { request, team } = find(await view(), (await ctx.params).id);
    return { request, team: publicTeam(team) };
  });

/** Approve (a wallet's signature, checked here), decline, or close. */
export const POST = (req: Request, ctx: Ctx) =>
  answer(async () => {
    const { id } = await ctx.params;
    const b = await bodyOf(req);
    const { addWitnesses, signedKeyHashes } = await import("@meshsdk/core");
    return change(async (db) => {
      const { request, team } = find(db, id);
      if (b.action === "approve") {
        if (request.closed) throw new ApiError(409, "This request was closed.");
        if (typeof b.witness !== "string" || !/^[0-9a-f]{2,20000}$/.test(b.witness)) throw new ApiError(400, "The approval is missing.");
        let tx: string;
        let keys: string[];
        try {
          tx = await addWitnesses(request.tx, b.witness);
          keys = await signedKeyHashes(tx);
        } catch {
          throw new ApiError(400, "That approval doesn't match this request.");
        }
        const approvals = keys.filter((k) => team.members.some((m) => m.keyHash === k));
        // A signature the team's rule doesn't know would only make the transaction bigger than its fee allows.
        if (approvals.length !== keys.length) throw new ApiError(403, "This wallet isn't in the team.");
        request.tx = tx;
        request.signed = approvals;
        request.declined = request.declined.filter((k) => !approvals.includes(k));
        return { request };
      }
      const who = memberBySecret(team, b.secret);
      if (!who) throw new ApiError(403, "Only a member can do this.");
      if (b.action === "decline") {
        if (request.signed.includes(who)) throw new ApiError(409, "You already approved this.");
        if (!request.declined.includes(who)) request.declined.push(who);
        return { request };
      }
      if (b.action === "close") {
        if (who !== request.by) throw new ApiError(403, "Only the person who asked can close it.");
        request.closed = true;
        return { request };
      }
      throw new ApiError(400, "Unknown action.");
    });
  });
