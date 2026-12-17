# Hyperfluid SDK: guide for AI agents

You are adding per-second stablecoin streams on Cardano to someone's app with `@hyperfluid-cardano/sdk`. Read this
first; the full API is in the SDK's README (below this guide in `llms-full.txt`, next to it in the npm package).

**Status: pre-release, not audited.** Version 0.1.0 is not on npm yet. If `npm install` can't find it, tell the user and
offer to build it from https://github.com/snehaa-eth/cardano-defi (`off-chain/`, `npm pack`). Don't substitute another
package.

## The idea

A sender locks a token amount once. It accrues to the recipient every second between a start and an end, and the
recipient withdraws whenever they like, less a 1% protocol fee. The sender can pause, resume or cancel; what was already
earned stays the recipient's. Each stream is an NFT, and whoever holds it is the recipient.

## Rules

1. **Start on `"preview"` or `"preprod"`.** Use `"mainnet"` only when the user asks for it in so many words. It moves
   real money.
2. **Amounts are strings in token units:** `"1000.5"`. Never a JavaScript number, and never base units in a string. A
   `bigint` means base units.
3. **Ada can't be streamed.** Use `"USDM"`, `"USDCx"`, `"DJED"` or `"iUSD"`, or `{ policyId, assetName, decimals }`.
4. **Resume a payroll, never restart it.** When `createBatch` throws a `BatchError`, save `e.state` and call
   `resumeBatch`. Calling `createBatch` again can pay people twice.
5. **Don't retry `create` blindly.** If it fails after the wallet signed, the transaction may still have gone through.
   Check `hf.list({ sender })` before offering to try again.
6. **Show `skipped` from `parseRecipients`.** Each entry is someone who won't be paid.
7. **Never handle seed phrases in a browser or write them to files.** In a browser the user's wallet signs. On a server
   the mnemonic comes from the environment.
8. **`isPaying` is not authentication.** Anyone can see who pays an address. Make the customer sign a message with the
   `from` wallet first, check on the server, and check again on a timer.
9. **Branch on error codes,** with `isStreamError(e, "NOTHING_ACCRUED")`, not on messages.
10. **Keep the provider key on the server** in production: pass a Mesh provider that points at your own proxy.
11. Only use functions listed in the README. There is no top-up, no recurring stream and no marketplace.

## Which call for which job

| The user wants | Use |
|---|---|
| To pay a salary, grant or vesting | `hf.create`, or `hf.templates` |
| To pay a team or a CSV | `parseRecipients`, `hf.createBatch`, `hf.resumeBatch` |
| A price or rate before connecting | `quote(network, spec)` |
| Subscriptions, access while paying | `hf.isPaying` on the server |
| A "claim" button | `hf.withdrawAll` |
| Live numbers on a page | `@hyperfluid-cardano/sdk/react`: `useStream`, `StreamTicker` |
| An activity list | `hf.history(id)` |
| Notifications | `hf.watch` in a long-running process |
| A multisig or DAO to sign | `hf.build.*`, which returns an unsigned transaction |
| A link or QR to share | `hf.shareUrl(id)` |

## Browser: connect, stream, claim

```ts
import { BrowserWallet } from "@meshsdk/core";
import { Hyperfluid, isStreamError } from "@hyperfluid-cardano/sdk";

export async function connect(walletName: string, blockfrost: string) {
  const browser = await BrowserWallet.enable(walletName); // "eternl", "lace", "vespr"…
  return Hyperfluid.connect({ network: "preview", wallet: browser.walletInstance, provider: { blockfrost } });
}

export async function payMonthly(hf: Hyperfluid, recipient: string) {
  const { streamId } = await hf.create({ recipient, token: "USDM", amount: "1000", end: { days: 30 }, name: "Salary" });
  return hf.shareUrl(streamId);
}

export async function claim(hf: Hyperfluid): Promise<string> {
  try {
    const { txHashes } = await hf.withdrawAll();
    return txHashes.length > 0 ? `Claimed in ${txHashes.length} transaction(s)` : "Nothing to claim yet";
  } catch (e) {
    if (isStreamError(e, "WRONG_NETWORK")) return "Switch your wallet to Preview";
    throw e;
  }
}
```

## Server: access while a payment flows

```ts
import { Hyperfluid } from "@hyperfluid-cardano/sdk";

const hf = await Hyperfluid.connect({ network: "preview", provider: { blockfrost: process.env.BLOCKFROST_ID! } });

/** `customer` must have proved they own this address. */
export const hasAccess = (customer: string) =>
  hf.isPaying({
    to: process.env.TREASURY_ADDRESS!,
    from: customer,
    token: "USDM",
    minRate: { amount: "10", per: { days: 30 } },
  });
```

## Before you say it's done

- It runs on Preview or Preprod with test tokens. The Hyperfluid app has a "Get 500 stables" button, and test ada comes
  from https://docs.cardano.org/cardano-testnets/tools/faucet.
- Every amount is a string, and no key or seed phrase is in client code.
- The user knows the contract isn't audited and that creating a stream locks about 6 ada, returned when it closes.
