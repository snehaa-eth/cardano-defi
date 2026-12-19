import { body, handle, signedIn } from "@/lib/server/http";
import { forAdmin, updateProfile } from "@/lib/server/orgs";

/** GET → { org }: one team, for its joined admins. */
export function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params;
    return Response.json({ org: (await forAdmin(await signedIn(), id)).org });
  });
}

/** PATCH { name?, description?, logo?, email? } → { org }: any joined admin edits the team's name and details. */
export function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params;
    const { org } = await forAdmin(await signedIn(), id, true);
    return Response.json({ org: await updateProfile(org, await body(req)) });
  });
}
