import { body, handle, str } from "@/lib/server/http";
import { issueNonce } from "@/lib/server/session";

/** POST { address } → { message }: the one-time text this wallet signs with CIP-30 signData to prove its key. */
export function POST(req: Request) {
  return handle(async () => {
    const { address } = await body<{ address: string }>(req);
    return Response.json({ message: await issueNonce(str(address, "address")) });
  });
}
