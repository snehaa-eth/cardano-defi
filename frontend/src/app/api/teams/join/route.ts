import { body, handle, signedIn, str } from "@/lib/server/http";
import { join } from "@/lib/server/orgs";

/** POST { token } → { org }: join through an invite link, with the invited wallet proven in this browser. */
export function POST(req: Request) {
  return handle(async () => {
    const { token } = await body<{ token: string }>(req);
    return Response.json({ org: await join(await signedIn(), str(token, "token")) });
  });
}
