import { handle, signedIn } from "@/lib/server/http";
import { accept } from "@/lib/server/orgs";

/** POST → { org }: the connected (acting) wallet joins a team that lists it as an admin. */
export function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => Response.json({ org: await accept(await signedIn(), (await ctx.params).id) }));
}
