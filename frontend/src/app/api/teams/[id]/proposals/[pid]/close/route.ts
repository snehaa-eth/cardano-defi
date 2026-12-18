import { handle, signedIn } from "@/lib/server/http";
import { forAdmin } from "@/lib/server/orgs";
import { close } from "@/lib/server/proposals";

/** POST → { proposal }: the proposer withdraws it. */
export function POST(_req: Request, ctx: { params: Promise<{ id: string; pid: string }> }) {
  return handle(async () => {
    const { id, pid } = await ctx.params;
    const { org, me } = await forAdmin(await signedIn(), id, true);
    return Response.json({ proposal: await close(org, me, pid) });
  });
}
