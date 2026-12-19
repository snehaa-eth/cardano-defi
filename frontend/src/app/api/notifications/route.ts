import type { NextRequest } from "next/server";
import { isNetwork } from "@/lib/networks";
import { body, handle, listedKeys } from "@/lib/server/http";
import { listFor, markRead } from "@/lib/server/notifications";

/** GET ?network= → { notifications }: the connected (signed-in) wallet's, newest first. */
export function GET(req: NextRequest) {
  return handle(async () => {
    const n = req.nextUrl.searchParams.get("network");
    return Response.json({ notifications: await listFor(await listedKeys(), isNetwork(n) ? n : undefined) });
  });
}

/** POST { ids } or { all: true } → mark read. */
export function POST(req: Request) {
  return handle(async () => {
    const b = await body<{ ids: string[]; all: boolean }>(req);
    await markRead(await listedKeys(), b.all === true ? "all" : Array.isArray(b.ids) ? b.ids : []);
    return Response.json({ ok: true });
  });
}
