import { limited } from "@/lib/rateLimit.server";
import type { NextRequest } from "next/server";
import { deserializeAddress } from "@meshsdk/core";
import { isNetwork } from "@/lib/networks";
import { handle, HttpError } from "@/lib/server/http";
import { db } from "@/lib/server/db";

/**
 * GET ?address=&network= → { count }: how many teams list this wallet as an admin who hasn't joined. No sign-in, so it
 * says how many and nothing else: which teams is shown only once the wallet has proven its key (GET /api/teams/invites).
 */
export function GET(req: NextRequest) {
  const slow = limited(req, "invited", 60, 60_000);
  if (slow) return slow;
  return handle(async () => {
    const q = req.nextUrl.searchParams;
    const network = q.get("network");
    let keyHash = "";
    try {
      keyHash = deserializeAddress(q.get("address") ?? "").pubKeyHash;
    } catch {
      // below
    }
    if (!keyHash || !isNetwork(network)) throw new HttpError(400, "A wallet address and a network are needed.");
    const count = await (await db()).orgs.countDocuments({ network, movedTo: { $exists: false }, admins: { $elemMatch: { keyHash, joinedAt: null } } });
    return Response.json({ count });
  });
}
