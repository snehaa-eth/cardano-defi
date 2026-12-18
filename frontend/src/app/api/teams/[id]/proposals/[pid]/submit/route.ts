import { handle, signedIn } from "@/lib/server/http";
import { forAdmin } from "@/lib/server/orgs";
import { submit } from "@/lib/server/proposals";

/** POST → { proposal }: with M signatures in, merge them and submit. Any admin may. */
export function POST(_req: Request, ctx: { params: Promise<{ id: string; pid: string }> }) {
  return handle(async () => {
    const { id, pid } = await ctx.params;
    const { org } = await forAdmin(await signedIn(), id, true);
    return Response.json({ proposal: await submit(org, pid) });
  });
}
