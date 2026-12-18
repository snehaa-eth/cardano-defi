import type { OrgView } from "./orgClient";
import { shortAddress } from "./format";

/** The keys a wallet's witness set really signed this transaction with (each checked against the body). */
export async function signersOf(unsignedTx: string, witnessSet: string): Promise<string[]> {
  // Mesh is heavy: loaded only when someone signs.
  const { addWitnesses, signedKeyHashes } = await import("@meshsdk/core");
  return signedKeyHashes(await addWitnesses(unsignedTx, witnessSet));
}

/**
 * Refuse a signature that isn't the connected admin's before it is sent. A wallet signs with the account it has
 * active, which isn't always the one the app shows (an extension that keeps several accounts, or switched since):
 * the result would be another admin's signature, or none.
 */
export async function requireSignedBy(org: OrgView, unsignedTx: string, witnessSet: string, me: string): Promise<void> {
  const keys = await signersOf(unsignedTx, witnessSet);
  if (keys.includes(me)) return;
  const who = (k: string) => {
    const a = org.admins.find((x) => x.keyHash === k);
    return a ? `${a.label || "an admin"} (${shortAddress(a.address)})` : `a key that isn't an admin (${k.slice(0, 8)}…)`;
  };
  const meant = who(me);
  throw new Error(
    keys.length === 0
      ? `Your wallet returned no signature for ${meant}. Open the wallet, switch to that account, reload this page and sign again.`
      : `Your wallet signed as ${keys.map(who).join(" and ")}, not as ${meant}: its active account isn't the one shown here. Switch the wallet to ${meant.split(" (")[0]}'s account, reload this page and sign again. Nothing was sent.`,
  );
}
