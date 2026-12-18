import { body, handle, signedIn } from "@/lib/server/http";
import { forAdmin } from "@/lib/server/orgs";
import { rebuild } from "@/lib/server/proposals";

/** POST { unsignedTx, summary, signed } → { proposal }: a new transaction for an expired or stale proposal's action. */
export function POST(req: Request, ctx: { params: Promise<{ id: string; pid: string }> }) {
  return handle(async () => {
    const { id, pid } = await ctx.params;
    const { org, me } = await forAdmin(await signedIn(), id, true);
    return Response.json({ proposal: await rebuild(org, me, pid, await body(req)) }, { status: 201 });
  });
}
