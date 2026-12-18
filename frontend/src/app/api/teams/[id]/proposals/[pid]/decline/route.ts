import { handle, signedIn } from "@/lib/server/http";
import { forAdmin } from "@/lib/server/orgs";
import { decline } from "@/lib/server/proposals";

/** POST → { proposal }: an admin says no (spec: declined once the threshold is out of reach). */
export function POST(_req: Request, ctx: { params: Promise<{ id: string; pid: string }> }) {
  return handle(async () => {
    const { id, pid } = await ctx.params;
    const { org, me } = await forAdmin(await signedIn(), id, true);
    return Response.json({ proposal: await decline(org, me, pid) });
  });
}
