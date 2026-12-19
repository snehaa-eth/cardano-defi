import { body, handle, signedIn } from "@/lib/server/http";
import { forAdmin } from "@/lib/server/orgs";
import { addSignature } from "@/lib/server/proposals";

/** POST { signed } → { proposal }: the admin's wallet's signTx(unsignedTx, true) result. Signing costs nothing. */
export function POST(req: Request, ctx: { params: Promise<{ id: string; pid: string }> }) {
  return handle(async () => {
    const { id, pid } = await ctx.params;
    const { org, me } = await forAdmin(await signedIn(), id, true);
    return Response.json({ proposal: await addSignature(org, me, pid, (await body<{ signed: string }>(req)).signed) });
  });
}
