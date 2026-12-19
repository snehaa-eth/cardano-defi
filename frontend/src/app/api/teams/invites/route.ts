import type { NextRequest } from "next/server";
import { isNetwork } from "@/lib/networks";
import { handle, listedKeys } from "@/lib/server/http";
import { invitesFor } from "@/lib/server/orgs";

/** GET ?network= → { invites }: teams that list one of this browser's signed-in wallets as an admin who hasn't joined. */
export function GET(req: NextRequest) {
  return handle(async () => {
    const n = req.nextUrl.searchParams.get("network");
    return Response.json({ invites: await invitesFor(await listedKeys(), isNetwork(n) ? n : undefined) });
  });
}
