# @hyperfluid-cardano/sdk

Per-second token streams on Cardano: payroll, grants and vesting that accrue by the second and settle when the recipient
withdraws. Every stream is a CIP-68 NFT, and whoever holds the NFT receives the stream. The SDK builds and checks every
transaction (create, batch payroll, withdraw, pause, resume, cancel, transfer) and reads streams from the chain. The
user's wallet signs; keys never reach the SDK. It works in the browser and in Node, on [MeshJS](https://meshjs.dev).

Building with an AI agent? Point it at `docs/ai-guide.md` in this package, or at
[llms-full.txt](https://hyperfluid-app.vercel.app/llms-full.txt) for everything in one file.

> **Not audited.** The canonical deployment is live on Preview and Preprod, and on Mainnet as a beta. Keep mainnet
> amounts small.

## Install

```bash
npm install @hyperfluid-cardano/sdk @meshsdk/core@2.0.1
```

`@meshsdk/core` is a peer dependency, so your app and the SDK share one copy.

## Quick start

```ts
import { BrowserWallet } from "@meshsdk/core";
import { Hyperfluid } from "@hyperfluid-cardano/sdk";

const browser = await BrowserWallet.enable("eternl"); // any CIP-30 wallet
const hf = await Hyperfluid.connect({
  network: "preprod",                       // "preview" | "preprod" | "mainnet"
  wallet: browser.walletInstance,            // the CIP-30 api signs (in Node, a MeshWallet)
  provider: { blockfrost: "<project id>" },  // or any Mesh provider
  partner: "acme-payroll",                   // optional: tags your transactions (CIP-20)
});

const { txHash, streamId, costs } = await hf.create({
  recipient: "addr_test1...",
  token: "USDM",          // from the registry, matched by policy id and asset name
  amount: "1000",         // a decimal string, never a float
  start: "now",
  end: { days: 30 },
  cliff: { days: 7 },     // optional
  name: "Monthly salary", // the NFT's name in wallets
});
```

The recipient later claims what has accrued:

```ts
const mine = await hf.list({ recipient: await browser.getChangeAddress() });
await hf.withdraw(mine.map((s) => s.id));
```

## API

### Create

| | |
|---|---|
| `hf.create(spec)` | One stream. Returns `{ txHash, streamId, nft, costs }`. |
| `hf.createBatch({ token, duration, recipients: [{ address, amount, name? }] }, onProgress?)` | Batch payroll: 5 streams per transaction. A longer list is split, and each part is signed, submitted and confirmed in turn. `hf.batchSize(n)` says how many signatures that takes. |
| `hf.resumeBatch(error or state)` | Carries on a batch that stopped, without paying anyone twice. |
| `hf.quote(spec)`, or `quote(network, spec)` before connecting | The rate, dates, cliff amount and fee of a stream that doesn't exist yet. |
| `parseRecipients(text, network)` | A pasted sheet or CSV into `recipients`, with the lines it left out and why. |
| `hf.templates.monthlySalary / vesting / grant` | Ready-made schedules. |

### Manage

| | signed by | |
|---|---|---|
| `hf.withdraw(id \| ids)` | NFT holder | Pays what accrued, less the 1% fee. The last withdrawal burns the NFT. |
| `hf.withdrawAll(onProgress?)` | NFT holder | Everything due on every stream the wallet receives, five per transaction. |
| `hf.pause(id)` | sender | Freezes accrual. |
| `hf.resume(id)` | sender | Restarts; the schedule moves out by the time paused. |
| `hf.cancel(id)` | sender | Refunds what hasn't accrued. What has stays in the stream, fully vested, for the holder. |
| `hf.transfer(id, to)` | NFT holder | Sends the NFT, and with it the stream. |

Each builds, checks, signs and submits, and returns `{ txHash, costs }`.

### Read

`hf.get(id)` gives a `HyperStream`; `hf.list({ recipient })`, `hf.list({ sender })` and `hf.list()` give several. A
`HyperStream` has `holder`, `accrued(now?)`, `claimable(now?)`, `claimableNow()`, `ratePerSecond()`, `withdrawn`,
`locked`, `status` (`"scheduled"`, `"cliff"`, `"streaming"`, `"paused"` or `"ended"`) and `format(units)`, all worked out
exactly as the validator does.

`hf.mine()` lists the streams the connected wallet receives, at any of its addresses. `stream.value({ rate, hazard })`
estimates what a stream's NFT is worth today against waiting for the end. `hf.shareUrl(id)` is the stream's public page.

### Charge by the second

`hf.isPaying` tells whether someone is streaming to you right now, so access can last exactly as long as the payment:

```ts
const ok = await hf.isPaying({
  to: myTreasury,
  from: customerAddress,
  token: "USDM",                                // required: a stream of some other token never counts
  minRate: { amount: "10", per: { days: 30 } }, // optional, summed over their streams
});
```

Call it on your server and repeat it on a timer: the sender can pause or cancel at any moment. First make the customer
prove they own `from` (a CIP-8 `signData`), since anyone can see who is paying you. Paused, scheduled, ended and
still-in-cliff streams don't count. A provider outage can read as "not paying", so allow a short grace period.

### Payroll that stops half way

More than five recipients take several signatures, so a batch can stop part way. `createBatch` checks every recipient
before the first one, and throws a `BatchError` if it stops later. Its `state` says who was paid (`completed`), who
wasn't (`remaining`), and which transaction might still land (`uncertain`):

```ts
try {
  await hf.createBatch(payroll);
} catch (e) {
  if (!isBatchError(e)) throw e;
  localStorage.setItem("payroll", JSON.stringify(e.state)); // plain data, if amounts are strings
}

await hf.resumeBatch(JSON.parse(localStorage.getItem("payroll")!));
```

Always resume; don't call `createBatch` again with the same list. While the last transaction could still land,
`resumeBatch` throws `BATCH_PENDING`: try again after `state.uncertain.expiresAt` plus two minutes.

### History and live changes

```ts
const { outcome, deposit, paidOut, refunded, events } = await hf.history(id); // works after the stream closed

const stop = hf.watch({ recipient: myAddress }, (e) => {
  if (e.type === "withdrawn") console.log(e.stream.format(e.amount!));
});
```

`watch` takes a stream id, `{ recipient }` or `{ sender }`, and reports `created`, `started`, `cliff`, `ended`, `paused`,
`resumed`, `cancelled`, `withdrawn`, `transferred` and `closed`. It polls (every 20 s by default), so it only sees changes
while it runs. `history` needs a Blockfrost-compatible provider; `watch` works with any, though others may take three
looks to report `closed`.

### React

```tsx
import { StreamTicker, useClaimable, useStream } from "@hyperfluid-cardano/sdk/react";

const { data: stream, loading } = useStream(hf, streamId);
return stream ? <StreamTicker stream={stream} /> : null; // 12.438217, ticking
```

`useStreams(hf, { recipient })` and `useClaimable(hf, address)` work the same way. The chain is read every 30 s; the
numbers in between come from the stream's own maths. React 18 or later, only if you import this path.

### Unsigned transactions

Every action is also on `hf.build` (`hf.build.cancel(id)`…). It returns a checked, unsigned `Prepared`:
`{ tx, cbor, txHash, costs, streamIds }`. Show the costs, then `tx.sign()` and `tx.submit()`, or hand `cbor` to a
multisig, a DAO tool or a backend signer.

A stream's sender can be a script (a multisig or DAO). Create it with `hf.build.createMany` and `senderIsScript: true`,
with the script's hash as `senderKeyHash`. The script then authorizes its actions with its own withdraw-0:

```ts
import { withdrawal } from "@meshsdk/core";

const { cbor } = await hf.build.cancel(streamId, {
  authorize: [withdrawal.native({ script: daoScript, amount: 0n })],
});
```

### Amounts, tokens and time

- Amounts are decimal strings in token units (`"1000.5"`), or a `bigint` of base units. Commas only group thousands:
  `"1,200.50"` works, `"1,5"` is `BAD_AMOUNT`. So is having more decimals than the token, never a rounding.
- Tokens come from the registry (`TOKENS`): USDM, USDCx, DJED and iUSD. On Preview and Preprod these are the faucet's
  test tokens; on Mainnet, the real ones. They are matched by policy id and asset name, never by ticker alone. Any other
  token: `{ policyId, assetName, decimals }`.
- **Ada can't be streamed.** The validator counts every lovelace in the stream's UTxO as streamed funds, so the ledger's
  minimum ada would be paid out too. Ada is refused with `TOKEN_NOT_SUPPORTED`.
- `start` is `"now"`, a `Date` or milliseconds; `end` and `cliff` also take a duration after the start (`{ days: 30 }`).

## Checks before signing

- **Network:** a wallet on the other network is refused at `connect` (`WRONG_NETWORK`), and so is a build whose
  validator isn't the deployed one (`BLUEPRINT_MISMATCH`).
- **Inputs** are checked against the validator's rules, and the sender and holder against the wallet.
- **Validity ranges** are set for you, on whole seconds, from a minute back to five minutes ahead.
- **Simulation:** Mesh evaluates every script while building, so a transaction the validator would refuse fails before
  the wallet opens.
- **The holder rule:** after building a pause, resume or cancel, the SDK reads the transaction back and refuses it if the
  recipient could claim less than they had earned (`UNSAFE_FOR_HOLDER`).
- **Costs:** every result has `costs`: the network fee, the protocol fee per token, and the ada deposit locked in new
  stream and NFT outputs (about 6 ada per stream). The deposit comes back when the stream closes.

## Errors

Every check throws a `StreamError` with a stable `code`, before anything is signed:

| code | meaning |
|---|---|
| `WRONG_NETWORK` | the wallet, or an address to pay, is on another network |
| `NO_WALLET` | a write without a wallet |
| `NOT_SENDER` / `NOT_HOLDER` | the wallet can't sign this action |
| `NOTHING_ACCRUED` | nothing to withdraw yet |
| `STREAM_NOT_FOUND` | no live stream with that id |
| `TOKEN_NOT_SUPPORTED` | ada, or a ticker not in the registry |
| `BAD_AMOUNT` | not a positive amount in the token's decimals |
| `BAD_STREAM` / `BATCH_SIZE` | the schedule or batch breaks the validator's rules |
| `WRONG_STATE` | e.g. pausing a paused stream |
| `BATCH_INCOMPLETE` / `BATCH_PENDING` | a batch stopped part way: pass the error to `resumeBatch` |
| `HISTORY_UNAVAILABLE` | the provider can't list an asset's transactions |
| `NEEDS_AUTHORIZATION` | a script sender's action without its withdraw-0 |
| `UNSAFE_FOR_HOLDER` | the transaction would cost the recipient what they had earned |
| `NO_SEED`, `BAD_PARAMS`, `NO_BLUEPRINT`, `BLUEPRINT_MISMATCH`, `NOT_A_STREAM` | wallet funds, deployment and data problems |

```ts
import { isStreamError } from "@hyperfluid-cardano/sdk";

try {
  await hf.withdraw(streamId);
} catch (e) {
  if (isStreamError(e, "NOTHING_ACCRUED")) showToast("Nothing to claim yet");
  else throw e; // wallet, provider and node errors pass through unchanged
}
```

## Lower level: StreamContract

`Hyperfluid` is built on `StreamContract`, which works in base units and POSIX milliseconds, takes explicit validity
windows, and returns Mesh's `BuiltTx`. Use it for full control, or to run your own deployment with your own treasury and
fee (its own script address and NFT policy):

```ts
import { StreamContract, validityWindow } from "@hyperfluid-cardano/sdk";

const shared = StreamContract.forNetwork("preview", { provider, wallet });
const mine = new StreamContract({ provider, network: "preprod", wallet, treasury: "addr_test1q...", feeBps: 50 });

const { from, until } = validityWindow();
const tx = await shared.withdraw(await shared.streamsHeldBy(myAddress), from, until);
await tx.sign();
await tx.submit();
```

The validator reads the bound that favours the recipient: Withdraw pays what accrued by `from`; Cancel and Pause take
effect at `until`, capped at the stream's end and at its pause; Resume restarts at `from`.

`@hyperfluid-cardano/sdk/node` wires a provider and a mnemonic wallet from environment variables (`CARDANO_NETWORK`,
`MNEMONIC`, `DEMETER_API_KEY` or a local devnet's `INDEXER_URL`). Don't import it in a browser bundle.

## Limits

- No top-up: adding funds to a running stream needs a new validator.
- A cancelled stream looks the same as one that ended on its own, so there is no `"cancelled"` status.
- Five streams per create transaction.
- The validator's rules are in [spec/stream.md](https://github.com/snehaa-eth/cardano-defi/blob/main/spec/stream.md).

## Developing this package

It lives in `off-chain/` of the Hyperfluid repository and bundles the validator from `blueprint/plutus.json` at build
time.

```bash
just -f ../on-chain/Justfile build   # writes blueprint/plutus.json
npm test                              # unit tests; the devnet test runs with `just test-integration`
npm pack                              # build and pack; publishing runs the tests with the blueprint required
```

`just deploy-stream` applies the parameters, runs the on-chain smoke test, and writes `deployments/<network>.json`. If
the script hash changes, update `src/deployments.ts`; the tests check the two agree.
