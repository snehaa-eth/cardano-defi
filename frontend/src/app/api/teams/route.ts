import type { NextRequest } from "next/server";
import { isNetwork } from "@/lib/networks";
import { body, handle, signedIn } from "@/lib/server/http";
import { create, mine } from "@/lib/server/orgs";
import { provenKeys } from "@/lib/server/session";

/** GET ?network= → { orgs }: the teams this browser's proven wallets are joined admins of. */
export function GET(req: NextRequest) {
  return handle(async () => {
    const n = req.nextUrl.searchParams.get("network");
    return Response.json({ orgs: await mine(await provenKeys(), isNetwork(n) ? n : undefined) });
  });
}

/** POST { name, network, threshold, admins: [{ address, label? }] } → { org, invites }. No transaction: the treasury exists at once. */
export function POST(req: Request) {
  return handle(async () => Response.json(await create(await signedIn(), await body(req)), { status: 201 }));
}
