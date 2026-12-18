import { handle, signedIn } from "@/lib/server/http";
import { forAdmin } from "@/lib/server/orgs";
import { get } from "@/lib/server/proposals";

/** GET → { proposal }. */
export function GET(_req: Request, ctx: { params: Promise<{ id: string; pid: string }> }) {
  return handle(async () => {
    const { id, pid } = await ctx.params;
    const { org } = await forAdmin(await signedIn(), id);
    return Response.json({ proposal: await get(org, pid) });
  });
}
