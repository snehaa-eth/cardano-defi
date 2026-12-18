import { body, handle, HttpError, str } from "@/lib/server/http";
import { forgetKeys, proveKey, provenKeys } from "@/lib/server/session";

/** GET → { keys }: the wallet keys this browser has proven. */
export function GET() {
  return handle(async () => Response.json({ keys: await provenKeys() }));
}

/** POST { address, signature, key } (the signData result for the nonce) → { keys }. */
export function POST(req: Request) {
  return handle(async () => {
    const b = await body<{ address: string; signature: string; key: string }>(req);
    try {
      const keys = await proveKey(str(b.address, "address"), { signature: str(b.signature, "signature"), key: str(b.key, "key") });
      return Response.json({ keys });
    } catch (e) {
      if (e instanceof HttpError) throw e;
      throw new HttpError(401, e instanceof Error ? e.message : "Sign-in failed.");
    }
  });
}

/** DELETE: forget every proven key in this browser. */
export function DELETE() {
  return handle(async () => {
    await forgetKeys();
    return Response.json({ keys: [] });
  });
}
