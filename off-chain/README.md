# @hyperfluid-cardano/sdk

Per-second token streams on Cardano: payroll, grants and vesting that accrue by the second and settle when the recipient
withdraws. Every stream is a CIP-68 NFT, and whoever holds the NFT receives the stream. The SDK builds and checks every
transaction (create, batch payroll, withdraw, pause, resume, cancel, transfer) and reads streams from the chain. The
user's wallet signs; keys never reach the SDK. It works in the browser and in Node, on [MeshJS](https://meshjs.dev).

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
| `hf.createSplit({ token, amount, end, recipients: [{ address, share }] })` | A split stream: one payment shared between up to 3 recipients by percentage (`share: 50`, at most 2 decimals, adding up to 100). Each gets their own stream and NFT, in one transaction; any rounding remainder goes to the first. Returns `{ txHash, groupId, streamIds, amounts, costs }`. |
| `hf.templates.monthlySalary / vesting / grant` | Ready-made schedules. |

### Manage

| | signed by | |
|---|---|---|
| `hf.withdraw(id \| ids)` | NFT holder | Pays what accrued, less the 1% fee. The last withdrawal burns the NFT. |
| `hf.pause(id)` | sender | Freezes accrual. |
| `hf.resume(id)` | sender | Restarts; the schedule moves out by the time paused. |
| `hf.cancel(id)` | sender | Refunds what hasn't accrued. What has stays in the stream, fully vested, for the holder. |
| `hf.transfer(id, to)` | NFT holder | Sends the NFT, and with it the stream. |

Each builds, checks, signs and submits, and returns `{ txHash, costs }`. For a split stream, `hf.pauseGroup(groupId)`,
`hf.resumeGroup(groupId)` and `hf.cancelGroup(groupId)` act on every live share in one transaction; each recipient
still withdraws their own share with `hf.withdraw(id)`.

### Read

`hf.get(id)` gives a `HyperStream`; `hf.getGroup(groupId)` a split stream's live members, largest share first; `hf.list({ recipient })`, `hf.list({ sender })` and `hf.list()` give several. A
`HyperStream` has `holder`, `accrued(now?)`, `claimable(now?)`, `claimableNow()`, `ratePerSecond()`, `withdrawn`,
`locked`, `status` (`"scheduled"`, `"cliff"`, `"streaming"`, `"paused"` or `"ended"`) and `format(units)`, all worked out
exactly as the validator does.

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

- Amounts are decimal strings in token units (`"1000.5"`), or a `bigint` of base units. More decimals than the token
  has is `BAD_AMOUNT`, never a rounding.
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
| `WRONG_NETWORK` | the wallet is on another network |
| `NO_WALLET` | a write without a wallet |
| `NOT_SENDER` / `NOT_HOLDER` | the wallet can't sign this action |
| `NOTHING_ACCRUED` | nothing to withdraw yet |
| `STREAM_NOT_FOUND` | no live stream with that id |
| `TOKEN_NOT_SUPPORTED` | ada, or a ticker not in the registry |
| `BAD_AMOUNT` | not a positive amount in the token's decimals |
| `BAD_STREAM` / `BATCH_SIZE` | the schedule or batch breaks the validator's rules |
| `WRONG_STATE` | e.g. pausing a paused stream |
| `NEEDS_AUTHORIZATION` | a script sender's action without its withdraw-0 |
| `UNSAFE_FOR_HOLDER` | the transaction would cost the recipient what they had earned |
| `BAD_ORG` / `TREASURY_SHORT` | an organisation's admins or threshold are invalid / its treasury can't cover the action |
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

## Organisations: a multisig treasury as sender

An organisation is an M-of-N native-script treasury (`atLeast(M, sig…)`). It can send streams, and its pause, resume
and cancel need M admin signatures, because the v3 validator accepts a script sender that spends one of its own UTxOs
in the transaction. A cancel returns the unearned part to the treasury, in an output tagged with the stream.

```ts
import {
  createOrg, selectTreasuryUtxos, pickCollateral, addAdminWitnesses, adminsSigned, STREAM_LOVELACE,
  StreamContract, type Treasury,
} from "@hyperfluid-cardano/sdk";
import { validity } from "@meshsdk/core";

const org = createOrg({ name: "Acme", network: "preprod", threshold: 3, admins: [a1, a2, a3, a4, a5] });
// org.address: fund it. org.scriptHash: the streams' sender. org.warnings: ALL_REQUIRED (M = N), SINGLE_SIGNER (M = 1).

const until = Date.now() + 48 * 3600_000;                       // the proposal's deadline
const treasury: Treasury = {
  scriptCbor: org.scriptCbor, scriptHash: org.scriptHash, address: org.address, threshold: org.threshold,
  utxos: selectTreasuryUtxos(await provider.fetchAddressUTxOs(org.address), { [unit]: amount, lovelace: STREAM_LOVELACE }),
  collateral: pickCollateral(await proposerWallet.getUtxos())!, // a pure-ada UTxO of 5 ada+ (key-locked)
  validUntil: until,
};
const c = StreamContract.forNetwork("preprod", { provider });
const { built } = await c.create([{ ...stream, senderKeyHash: org.scriptHash }], [validity({ until })], { treasury });
// or c.createSplit(split, extra, { treasury }), c.pause/resume/cancel(streams, from, until, { treasury }),
//    c.withdraw(held, from, until, [], { treasury }) for a stream paid to the org.

// Each admin signs the unsigned body on their own (CIP-30 signTx(tx, true)); merge, check, submit.
let tx = built.tx;
for (const w of witnessSets) tx = await addAdminWitnesses(tx, w);   // keeps the body bytes
if ((await adminsSigned(tx, org.admins.map((a) => a.keyHash))).length < org.threshold) throw new Error("not enough");
await provider.submitTx(tx);
```

- `selectTreasuryUtxos` takes few UTxOs (largest first per token, then ada with a 5-ada buffer), so concurrent
  proposals rarely spend the same one. Put `STREAM_LOVELACE` per new stream into `need.lovelace`: each stream's UTxO
  and NFT output take about 7.4 ada of min-ada from the treasury.
- The collateral must be a key-locked UTxO, so the proposer puts it up and signs as one of the M.
- Pause and cancel take effect at the deadline (`until`), not when they land: keep it short for those.
- The Hyperfluid app keeps proposals, signatures and deadlines in a database. See the repository README.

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
