import { body, handle, signedIn } from "@/lib/server/http";
import { forAdmin } from "@/lib/server/orgs";
import { list, propose } from "@/lib/server/proposals";

type Ctx = { params: Promise<{ id: string }> };

/** GET → { proposals }: newest first, each with its live status (expired, stale and confirmed are checked here). */
export function GET(_req: Request, ctx: Ctx) {
  return handle(async () => {
    const { org } = await forAdmin(await signedIn(), (await ctx.params).id);
    return Response.json({ proposals: await list(org) });
  });
}

/** POST { kind, params, unsignedTx, summary, signed } → { proposal }: `signed` is the proposer's own signature. */
export function POST(req: Request, ctx: Ctx) {
  return handle(async () => {
    const { org, me } = await forAdmin(await signedIn(), (await ctx.params).id, true);
    return Response.json({ proposal: await propose(org, me, await body(req)) }, { status: 201 });
  });
}
