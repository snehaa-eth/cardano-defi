import type { NextRequest } from "next/server";
import { isNetwork } from "@/lib/networks";
import { handle } from "@/lib/server/http";
import { mine } from "@/lib/server/orgs";
import { waiting } from "@/lib/server/proposals";
import { provenKeys } from "@/lib/server/session";

/** GET ?network= → { waiting }: open proposals that one of this browser's proven wallets still has to sign or decline. */
export function GET(req: NextRequest) {
  return handle(async () => {
    const keys = await provenKeys();
    if (keys.length === 0) return Response.json({ waiting: [] });
    const n = req.nextUrl.searchParams.get("network");
    return Response.json({ waiting: await waiting(await mine(keys, isNetwork(n) ? n : undefined), keys) });
  });
}
