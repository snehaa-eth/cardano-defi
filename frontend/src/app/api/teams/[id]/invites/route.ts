import { body, handle, HttpError, signedIn, str } from "@/lib/server/http";
import { forAdmin, invite } from "@/lib/server/orgs";

/** POST { keyHash } → { token }: a new invite link for an admin who hasn't joined yet. Any joined admin may ask. */
export function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params;
    const { org } = await forAdmin(await signedIn(), id, true);
    if (org.movedTo) throw new HttpError(409, "This team moved to a new treasury: invite from the new team.");
    const keyHash = str((await body<{ keyHash: string }>(req)).keyHash, "keyHash");
    const admin = org.admins.find((a) => a.keyHash === keyHash);
    if (!admin) throw new HttpError(404, "Not an admin of this team.");
    if (admin.joined) throw new HttpError(409, "This admin has already joined.");
    return Response.json({ token: await invite(org.id, keyHash) }, { status: 201 });
  });
}
