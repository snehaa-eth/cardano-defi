import { limited } from "@/lib/rateLimit.server";
import { body, handle, HttpError, str } from "@/lib/server/http";
import { issueNonce } from "@/lib/server/session";

/** POST { address } → { message }: the one-time text this wallet signs with CIP-30 signData to prove its key. */
export function POST(req: Request) {
  const slow = limited(req, "nonce", 20, 60_000);
  if (slow) return slow;
  return handle(async () => {
    const { address } = await body<{ address: string }>(req);
    try {
      return Response.json({ message: await issueNonce(str(address, "address")) });
    } catch (e) {
      if (e instanceof HttpError) throw e;
      throw new HttpError(400, e instanceof Error ? e.message : "That isn't a wallet address.");
    }
  });
}
