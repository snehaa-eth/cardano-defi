# Hyperfluid

**Token streams on Cardano.** Payroll, grants and vesting that accrue by the second and settle when the recipient
withdraws. Every stream is an NFT: whoever holds it receives the stream, so a stream can be transferred or sold.

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
![Aiken](https://img.shields.io/badge/Aiken-v1.1.24-blue)
![Plutus](https://img.shields.io/badge/Plutus-V3-blue)
![Networks](https://img.shields.io/badge/live%20on-Preview%20%7C%20Preprod%20%7C%20Mainnet%20beta-orange)

- **Per-second streaming** of any of four test stablecoins (tUSDM, tUSDCx, tDJED, tiUSD), with an optional cliff.
  On Preprod you can also stream Moneta's own test USDM (`tUSDM`, policy
  `e675b46e4d2242c991a8932a99db3044e80515ae14b4c4ccf6b3f4c9`), listed as `tUSDM` in the app's token picker. The faucet doesn't hand it out.
- **Stream NFTs** (CIP-68). The holder of the user token is the recipient, so sending it hands over the rest of the
  stream.
- **Withdraw any time** the accrued amount. A 1% protocol fee goes to the treasury.
- **Sender controls:** pause, resume, and cancel. Cancel never takes back what has already accrued.
- **Batch payroll:** up to 5 streams, with their NFTs, created in one transaction.
- **DAO-ready:** the sender can be a script (multisig or DAO) that authorizes through a withdraw-0.

> Testnet software. The contract has its own tests and an on-chain smoke test, but it has **not been audited**. Do not
> use it with real funds.
Multisig
---

## Demo video

[![Hyperfluid demo: watch on YouTube](https://img.youtube.com/vi/tkM5c7iFBp0/maxresdefault.jpg)](https://youtu.be/tkM5c7iFBp0)

**[▶ Watch the demo on YouTube](https://youtu.be/tkM5c7iFBp0)**: create a stream from one sentence, sign it in Eternl, watch it
stream by the second, claim it, and verify it on Cardanoscan. Recorded on the live app on Cardano Preview.

---

## Pitch deck

**[📄 Open the Hyperfluid pitch deck (PDF)](Hyperfluid%20pitch%20deck.pdf)**

The deck is [`Hyperfluid pitch deck.pdf`](Hyperfluid%20pitch%20deck.pdf) at the root of this repository. GitHub opens it
in the browser, and it can be downloaded from there.

---

## Build on Hyperfluid (SDK)

Any app can create and manage streams with the TypeScript SDK in [`off-chain/`](off-chain/README.md),
`@hyperfluid-cardano/sdk`. It works in the browser and in Node.

```ts
const hf = await Hyperfluid.connect({ network: "preprod", wallet, provider: { blockfrost: projectId } });
await hf.create({ recipient, token: "USDM", amount: "1000", start: "now", end: { days: 30 }, cliff: { days: 7 } });
```

It creates single streams and batch payroll, reads streams by id, sender or recipient with their live numbers, and
withdraws, pauses, resumes, cancels and transfers them. Every transaction is checked before the wallet signs, including
a check that the recipient keeps what they have earned. Unsigned builds are available for multisig and DAO senders.
Only native tokens can be streamed, not ada. See [off-chain/README.md](off-chain/README.md), or the `/docs` page of the
app.

---

## Screenshots

![Landing page: every payment, one stream](docs/screenshots/landing.png)

<table>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/dashboard.png" alt="Dashboard with net flow, protocol stats and live streams" />
      <p align="center"><b>Dashboard</b>: net flow, protocol-wide stats and your live streams</p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/new-stream.png" alt="Create stream form with a plain-language prompt and NFT preview" />
      <p align="center"><b>New stream</b>: describe it in a sentence or pick a template, then review and sign</p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/stream.png" alt="Stream detail with accrual progress, withdraw breakdown and sell-now value" />
      <p align="center"><b>Stream detail</b>: per-second accrual, pause/cancel/withdraw, and what the stream is worth today</p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/stream-nft.png" alt="Stream NFT card with CIP-68 metadata" />
      <p align="center"><b>Stream NFT</b>: the CIP-68 pair; whoever holds the (222) user token is the recipient</p>
    </td>
  </tr>
</table>

---

## Contents

- [Demo video](#demo-video)
- [Pitch deck](#pitch-deck)
- [Screenshots](#screenshots)
- [Live deployment](#live-deployment)
- [Architecture](#architecture)
- [The stream contract](#the-stream-contract)
- [Repository layout](#repository-layout)
- [Getting started](#getting-started)
- [Testing](#testing)
- [Deploying](#deploying)
- [Configuration](#configuration)
- [License](#license)

---

## Live deployment

The stream contract is live on **Preview** and **Preprod**. Both networks run the same script, so the hash and the
address are the same on each. This is v2 of the contract: split streams, and Cancel and Pause capped at the stream's end. **Mainnet** still runs v1
as a beta until its streams are migrated; see [Mainnet (beta)](#mainnet-beta).

| | Value |
|---|---|
| Stream script hash | `de97c02eec5009bfcaa4237010c3b54636259419a1ca6b14aa849c02` |
| Stream NFT policy ID | `de97c02eec5009bfcaa4237010c3b54636259419a1ca6b14aa849c02` (the same script mints the NFTs) |
| Stream script address | `addr_test1wr0f0spwa3gqn0725s3hqyxrk4rrvfv5rxsu56c542zfcqsdhufxu` |
| Treasury (receives the fee) | `addr_test1qpeuecd2d0pk4uaw6u2vupa7lu9c8f0qjwpw244xtvlv7j0kc92th8q6s9d3dum97q00westv2p9g753dwpmstrcumksx4qfhl` |
| Protocol fee | 100 bps (1%) of every withdrawal |
| Test token policy (tUSDM, tUSDCx, tDJED, tiUSD) | `d0e8da5e2bf496457281e83925b573a861d29d08be8a7dd6bc788b7d` |
| tUSDM asset name (hex) | `745553444d` |
| tUSDCx asset name (hex) | `745553444378` |
| tDJED asset name (hex) | `74444a4544` |
| tiUSD asset name (hex) | `7469555344` |
| Unparameterized validator | `stream.stream` in [`blueprint/plutus.json`](blueprint/plutus.json) |

Explorers:

- Script address on [Preview](https://preview.cardanoscan.io/address/addr_test1wr0f0spwa3gqn0725s3hqyxrk4rrvfv5rxsu56c542zfcqsdhufxu) and [Preprod](https://preprod.cardanoscan.io/address/addr_test1wr0f0spwa3gqn0725s3hqyxrk4rrvfv5rxsu56c542zfcqsdhufxu).
- Treasury on [Preview](https://preview.cardanoscan.io/address/addr_test1qpeuecd2d0pk4uaw6u2vupa7lu9c8f0qjwpw244xtvlv7j0kc92th8q6s9d3dum97q00westv2p9g753dwpmstrcumksx4qfhl) and [Preprod](https://preprod.cardanoscan.io/address/addr_test1qpeuecd2d0pk4uaw6u2vupa7lu9c8f0qjwpw244xtvlv7j0kc92th8q6s9d3dum97q00westv2p9g753dwpmstrcumksx4qfhl).

A Plutus validator has no separate deploy transaction: its script is attached to every transaction that uses it. Here
"deployed" means the parameters are fixed, which fixes the address, and the whole lifecycle has run on chain.

### On-chain smoke test

Every step below is a real transaction on each network. The run is recorded in
[`off-chain/deployments/preview.json`](off-chain/deployments/preview.json) and
[`preprod.json`](off-chain/deployments/preprod.json).

| Step | What it proves | Preview | Preprod |
|---|---|---|---|
| Create | stream funded, its NFT pair minted | [`52e1397c…`](https://preview.cardanoscan.io/transaction/52e1397c2f3440eb4c1ffbb6470c475bd6dd08f14486c935bcda9cdfab0e8efc) | [`9e5b548c…`](https://preprod.cardanoscan.io/transaction/9e5b548c3430d25fc9aef5005f4ff4865f66e7974e10a7fbc5154090edef5bbd) |
| Withdraw | the NFT holder claims what has accrued, and the 1% fee goes to the treasury | [`62ab933e…`](https://preview.cardanoscan.io/transaction/62ab933e278a46c830ce103aed6c3f5f7affdbcefd36e8b5a4c87dbe6f53b20f) | [`b83668ee…`](https://preprod.cardanoscan.io/transaction/b83668ee092b0e2d26dcbce2c36aaf0fe4e803ed0dd5a931ee2293db4cea20be) |
| Pause | accrual frozen | [`d78d743a…`](https://preview.cardanoscan.io/transaction/d78d743af9b8c33f87bdd390a96e6869d51ee809c3b785f5ed33eb96f1ad4ecd) | [`38238993…`](https://preprod.cardanoscan.io/transaction/38238993b6c01876ddce20c6b43008aebabd345bc4efce142b3064ad728087f3) |
| Resume | schedule moved out by the time paused | [`f54310be…`](https://preview.cardanoscan.io/transaction/f54310befa23f04e7412b968f692e72a2e341e8632689207ab892ca0f68948cd) | [`4eb555df…`](https://preprod.cardanoscan.io/transaction/4eb555df37b056aa21c8ba27c6164f6de9c7467f08af546c36d32be48f029924) |
| Cancel | the earned share stays locked for the holder; the sender takes the rest | [`dcc99fbf…`](https://preview.cardanoscan.io/transaction/dcc99fbf8dd90d018fd75618c92e421b6bceb1a4345e9b81f1aaff0a5c898a05) | [`6bda0239…`](https://preprod.cardanoscan.io/transaction/6bda02392f45d713bd45e00b7970f3c206150ac5fafe04807f467e10303facf0) |
| Transfer | the NFT is sent to another wallet (a plain payment) | [`8e3809e6…`](https://preview.cardanoscan.io/transaction/8e3809e6f47656c59f6fc47c0949c262ba274590649dd3d15a74def09b857cab) | [`56522900…`](https://preprod.cardanoscan.io/transaction/56522900f434497b7e32e2536d75b044bf751a88ade6c5b049b1a987ea2256ad) |
| Holder withdraw | the **new** holder takes the rest; the NFT is burned | [`2ebdb0b1…`](https://preview.cardanoscan.io/transaction/2ebdb0b160e52277fb5dbd678a71a2a8dfa7a777ab4ece4cf5b551ca631b09d4) | [`55f1b195…`](https://preprod.cardanoscan.io/transaction/55f1b1954c301250650b5cd91d187556349e9ed01c2120acc3aeb94b921ecc28) |
| Batch create | three streams and three NFTs in one transaction | [`29106572…`](https://preview.cardanoscan.io/transaction/2910657267d021bdc901fe283f24df0b496e90e370292de86f3a3e7d73868f1a) | [`efaef260…`](https://preprod.cardanoscan.io/transaction/efaef26093abb127695e56631aff8c81981097ea7c237b86a5bc7da2dde07899) |
| Batch cancel ×3 | cancel before start: each stream closes and its NFT is burned | [`74e49385…`](https://preview.cardanoscan.io/transaction/74e49385fb92f185db5e28ebd2f7a8255af00ebf8d60583425aed2524e7bda3e) [`299fb672…`](https://preview.cardanoscan.io/transaction/299fb6727af19c0ff0aa589d0743c4b490ddb5a81b7ee2c28f1d59d97742dcb6) [`496490d5…`](https://preview.cardanoscan.io/transaction/496490d54b0096163410acafd65151700b47fd54f0da17679a52338f1dadbc49) | [`659a839f…`](https://preprod.cardanoscan.io/transaction/659a839f9d60d18771773c7e32e7dd96103e2ecf78fbe39a2a6d96d095abae56) [`52998019…`](https://preprod.cardanoscan.io/transaction/52998019828462ab294cfe6d311b60a63a21bde0cf7ca8c779d0330b9dec998b) [`57fe88ce…`](https://preprod.cardanoscan.io/transaction/57fe88ceb48ee2118d08bc4375e46fac7a97a44e638bbc276a60ba585fe07624) |
| Split create | one payment split 50/30/20 between three recipients: three streams, three NFTs, one transaction | [`b8e0dd2e…`](https://preview.cardanoscan.io/transaction/b8e0dd2e4495a6d9259aec35667dd12fd75da8520868a9bb1364dcc5d4946354) | [`5219dc6c…`](https://preprod.cardanoscan.io/transaction/5219dc6cac21269532788351dd722e83b1daa49be833f9c7caf475e1b66c1b9d) |
| Split withdraw ×3 | each recipient withdraws their own share from their own UTxO | [`6bb78546…`](https://preview.cardanoscan.io/transaction/6bb785460df5c2c474b3197aa857e9a4a0e085bd32f29ec3ee6d36cc9fb9141e) [`fcb5741f…`](https://preview.cardanoscan.io/transaction/fcb5741f9d7632a26673046fea940d84cb80e942d15e8d8ce2a57b1a5c4f11fd) [`0dd19cee…`](https://preview.cardanoscan.io/transaction/0dd19cee76d2430f560847c7625ce6baf8bc69c049dee1d0ab88fcfff04d00ee) | [`66e4b820…`](https://preprod.cardanoscan.io/transaction/66e4b82072a9f1f8716e6b85cafb94a78c335bb50dd5e6a418e1892e1a7fcb84) [`40c566f5…`](https://preprod.cardanoscan.io/transaction/40c566f588cfbf9fcca56539242d104e46b6c1c1c2a3619b97bf93f5b5e9ef01) [`6a23a7d8…`](https://preprod.cardanoscan.io/transaction/6a23a7d80773ccf08d800d835a80a41ab408039dcdb942120f34b76e313e0cb5) |
| Split cancel | the sender cancels the whole group in one transaction; each recipient keeps what they earned | [`0a62ad86…`](https://preview.cardanoscan.io/transaction/0a62ad86004767b296bcc54c9872758a14c86cf4ea5f071699899d561858bc35) | [`f84d1ff7…`](https://preprod.cardanoscan.io/transaction/f84d1ff773b547d475d0a5f0f439a3899a3f4fe7581784bf582b1641fbc28f7a) |
| Split close | each holder's final withdrawal burns their NFT | [`d446cd01…`](https://preview.cardanoscan.io/transaction/d446cd0177ba34ab48ceef5a6c52d15c7453fd39da1e88536adfe0cf8be9e823) [`a03a3b16…`](https://preview.cardanoscan.io/transaction/a03a3b161115d05bc1511b5c630171bf1d4e223aabdec3baa51a42fe4ab0b5f6) [`aa9a3fc4…`](https://preview.cardanoscan.io/transaction/aa9a3fc4b997568fb450cec00046eb6c6a3918272ef4ae814caf85c76c7fca17) | [`f5756908…`](https://preprod.cardanoscan.io/transaction/f5756908e09982d6843f506d0d946fa4ad8bfd72278e240abba737f0b2f1dce6) [`39337384…`](https://preprod.cardanoscan.io/transaction/39337384a671d79b9a0befd306acedfc7cbb5766bfd030df91b9da503e916a77) [`c4c477a0…`](https://preprod.cardanoscan.io/transaction/c4c477a0764b4693c6ebc1d4f44f64424200d0913eb0c386e7dd0080a311ef41) |

### Mainnet (beta)

Mainnet runs **v1** of the script, with real stablecoins: no split streams, and without the Cancel cap that v2 adds.
It moves to v2 when its streams are migrated. The contract has **not been audited**, so keep
mainnet amounts small. The parameters are recorded in [`off-chain/deployments/mainnet.json`](off-chain/deployments/mainnet.json).

| | Value |
|---|---|
| Stream script address | `addr1w90gn8zpzgfvavahyjds05cujc89dvxvc4r7t9fgtlpqfucwtzpn6` |
| Stream script hash / NFT policy ID | `5e899c411212ceb3b7249b07d31c960e56b0ccc547e595285fc204f3` |
| Treasury | `addr1q9euecd2d0pk4uaw6u2vupa7lu9c8f0qjwpw244xtvlv7j0kc92th8q6s9d3dum97q00westv2p9g753dwpmstrcumks9rafmq` |

| Step | What happened | Mainnet |
|---|---|---|
| Create | 10 USDM locked in a stream and its NFT pair minted (block 14,321,100, 12 Dec 2026) | [`d197aea5…`](https://cardanoscan.io/transaction/d197aea54a9b74085c9d01c2b0f6d9d4f88a2796d98ba6cb43aae6383f432abf) |

---

## Architecture

Hyperfluid is four components with no imports between them. They connect only through two shared files:

- **`blueprint/plutus.json`**: the compiled contract (CIP-57), produced by `on-chain/` and read by everyone else.
- **`.env`**: connection settings, such as which network to use and where a local devnet runs.

```mermaid
flowchart LR
  subgraph build["Build time"]
    OC["on-chain/<br/>Aiken validator<br/>(spend + mint)"] -- "aiken build" --> BP[("blueprint/<br/>plutus.json")]
  end

  subgraph run["Run time"]
    FE["frontend/<br/>Next.js + MeshJS"]
    OFF["off-chain/<br/>MeshJS library + CLI"]
    API["frontend /api/*<br/>(server routes)"]
  end

  BP --> OFF
  BP -->|/api/blueprint| FE
  W["CIP-30 wallet<br/>Eternl · Lace · …"] <-->|sign| FE
  FE --> API
  API -->|"key added<br/>server-side"| D["Demeter<br/>Blockfrost API"]
  OFF --> D
  D <--> C[("Cardano<br/>Preview / Preprod")]
  DV["devnet/<br/>Yaci DevKit"] -. ".env (INDEXER_URL)" .-> OFF
```

| Component | Stack | What it does |
|---|---|---|
| [`on-chain/`](on-chain/) | Aiken v1.1.24, Plutus V3, stdlib v4, [contracts-library](https://github.com/input-output-hk/contracts-library) v0.2.0 | The `stream` validator: the spending rules and the NFT minting policy in one script. Its `build` writes the blueprint. |
| [`off-chain/`](off-chain/) | TypeScript, MeshJS 2.0.1 | A browser-safe library that builds every stream transaction ([`src/stream.ts`](off-chain/src/stream.ts)), plus the deploy and smoke-test script. |
| [`frontend/`](frontend/) | Next.js 16, React 19, MeshJS 2.0.1 | The dApp. Its CIP-30 wallet signs real transactions, every stream is read from the chain, and it can switch between Preview and Preprod. See [`frontend/README.md`](frontend/README.md). |
| [`devnet/`](devnet/) | Yaci DevKit | A throwaway local chain for integration tests. |
| [`spec/`](spec/) | Markdown | The protocol specification the code is reviewed against: [`spec/stream.md`](spec/stream.md). |

How it fits together:

- **The frontend never touches `off-chain/` directly.** It reads the validator from the blueprint through
  `/api/blueprint`, and it has its own transaction builder ([`frontend/src/lib/contract.ts`](frontend/src/lib/contract.ts))
  that mirrors the off-chain one.
- **The Demeter key stays on the server.** Every chain read and submit goes through `/api/chain/<network>/…`, which
  adds the key, so it never reaches the browser.

### Life of a stream

```mermaid
sequenceDiagram
  actor S as Sender
  participant V as stream script
  actor H as NFT holder
  participant T as Treasury

  S->>V: Create: deposit + mint NFT pair (MintStreams)
  V-->>H: user token (222) to the recipient
  Note over V: reference token (100) stays in the stream UTxO
  H->>V: Withdraw (spends the UTxO holding the NFT)
  V-->>H: accrued − 1%
  V-->>T: 1% fee (tagged with the stream's out-ref)
  S->>V: Pause / Resume
  H-->>H: Transfer the NFT: the new holder is now the recipient
  S->>V: Cancel: earned share stays locked for the holder, rest to sender
  H->>V: Final Withdraw: closes the stream, burns both tokens
```

---

## The stream contract

One parameterized validator, [`on-chain/validators/stream.ak`](on-chain/validators/stream.ak):
`stream(treasury: Address, fee_bps: Int)`. It has two purposes:

- **`spend`** guards each stream UTxO. Its redeemers are `Withdraw`, `Cancel`, `Pause` and `Resume`.
- **`mint`** mints each stream's NFT pair (`MintStreams { seed, count }`) and allows burning (`BurnNfts`).

Because one script does both, the NFT policy ID is the script's own hash, and the stream address is that same script.

**Datum.** The datum uses the CIP-68 shape, so wallets can show the NFT's name and image:

```
StreamState { metadata: Data, version: Int, stream: StreamDatum }

StreamDatum {
  sender: Credential,            -- authorizes Cancel / Pause / Resume (key or script)
  nft: ByteArray,                -- 28-byte stream id
  token_policy, token_name,      -- the streamed asset
  amount: Int,                   -- the deposit
  start_time, cliff_time, end_time: Int,   -- POSIX ms
  paused_at: Option<Int>,
}
```

**NFT pair.**

- Names: the reference token is `000643b0‖id` (CIP-68 label 100) and the user token is `000de140‖id` (label 222).
- Ids: `id = blake2b_224(i ‖ seed.index ‖ seed.tx_id)` for the `i`-th stream minted with a seed UTxO. The minting
  transaction must spend that seed, and a UTxO can only be spent once, so every id is unique.

**Accrual.** `floor(amount × (t − start) / (end − start))`, from contracts-library's `vesting/linear`. Nothing accrues
before the cliff, and accrual is frozen while paused. The amount already withdrawn is never stored: it is computed as
`amount − locked`.

| Action | Authorized by | Rule |
|---|---|---|
| `Withdraw` | NFT holder | Claim `accrued − withdrawn`, and pay 1% to the treasury. The rest continues. The last withdrawal burns both tokens. |
| `Cancel` | Sender | What the holder has earned stays locked for them, fully vested. The sender takes the rest. If nothing is owed, the stream closes and its reference token is burned. |
| `Pause` | Sender | Freeze accrual. |
| `Resume` | Sender | Move the schedule out by the time paused. What had accrued is unchanged. |

**Safeguards**, each covered by a test:

- Only the current NFT holder can withdraw.
- Fee outputs are tagged with their stream's out-ref, so two streams can't share one payout.
- Every continuation carries exactly its own reference token and nothing else.
- NFTs can only be minted together with a fully funded, well-formed stream.
- Time bounds always favour the recipient.

The full rules and invariants are in [`spec/stream.md`](spec/stream.md).

---

## Repository layout

```
.
├── Justfile                  # build / test / clean for every component
├── LICENSE                   # MIT
├── AGENTS.md                 # guidance for AI coding agents (CLAUDE.md imports it)
├── .env                      # shared, non-secret settings: CARDANO_NETWORK
├── blueprint/plutus.json     # CIP-57 blueprint: build artifact of on-chain/
├── spec/stream.md            # protocol specification
├── on-chain/
│   ├── validators/stream.ak  # the validator + 84 tests
│   └── lib/stream/           # types.ak (datum, redeemers), helpers.ak (accrual, NFT names, checks)
├── off-chain/
│   ├── src/stream.ts         # StreamContract: create (batch + NFT mint), withdraw, cancel, pause, resume
│   ├── src/node.ts           # env loading, Demeter/Yaci provider, wallet from mnemonic
│   ├── src/deploy-stream.ts  # apply params + on-chain smoke test; `sweep` closes leftovers
│   ├── src/*.test.ts         # offline tests + devnet integration test
│   └── deployments/          # recorded deployments and smoke-test tx hashes
├── frontend/
│   ├── src/app/              # routes: dashboard, create, streams, payroll, NFT, admin, /api/*
│   └── src/lib/              # contract.ts (txs), wallet.ts (CIP-30), store.tsx, chain.ts, networks.ts
└── devnet/                   # Yaci DevKit integration harness
```

---

## Getting started

**Prerequisites**

- [Aiken](https://aiken-lang.org) v1.1.24
- Node.js 20+ (developed on 24)
- [just](https://just.systems)
- A [Demeter](https://demeter.run) Blockfrost-compatible API key for each testnet you use
- Optional: [Yaci DevKit](https://devkit.yaci.xyz), for the local devnet test

**Build and test everything**

```bash
just build    # on-chain first (writes blueprint/plutus.json), then off-chain and frontend
just test     # contract tests, off-chain tests, frontend tests, devnet integration (skipped if no devnet)
just clean    # remove build artifacts
```

**Run the app**

```bash
just -f frontend/Justfile dev    # http://localhost:3000 (landing page; the app is at /dashboard)
```

Connect a CIP-30 wallet (Eternl, Lace, …) that is on Preview or Preprod. Get test ada from the
[Cardano faucet](https://docs.cardano.org/cardano-testnets/tools/faucet), then press "Get 500 stables" in the navbar
for 500 each of tUSDM, tUSDCx, tDJED and tiUSD (this needs `FAUCET_MNEMONIC` set, see [Configuration](#configuration)).
The token list is `frontend/src/lib/tokens.ts`: adding a stablecoin there adds it to the faucet, the pickers and the
balances. The contract needs no change, because each stream's datum names its own token.

---

## Testing

| What | Command |
|---|---|
| All contract tests (84) | `cd on-chain && aiken check` |
| Contract test report | `just -f on-chain/Justfile report` → [`on-chain/TEST_REPORT.md`](on-chain/TEST_REPORT.md) |
| One group | `aiken check -m withdraw` · `-m cancel` · `-m mint` · `-m "stream.{pause}"` |
| A single test | `aiken check -m "stream.{withdraw_by_new_holder_after_transfer}" -e` |
| Show traces on failure | `aiken check -t verbose` |
| Off-chain unit tests | `just -f off-chain/Justfile test` |
| Frontend tests | `just -f frontend/Justfile test` |
| Everything | `just test` |

The contract tests cover:

- NFT minting: single, batch, unspent seed, extra tokens, an underfunded stream, a bad schedule.
- Withdraw: before start, during the cliff, at halfway, a short fee, over-claiming, without the NFT, after a transfer,
  the final burn.
- Cancel: by the sender, by a non-sender, shorting the holder, before the cliff, by a DAO script, and stretching
  an ended or paused stream to claw back earned funds.
- Pause and resume, double satisfaction across streams, and stray funds sent to the script.
- Attacks on the fee (wrong address, untagged, tagged for another stream), open validity ranges, a continuation that
  changes the datum, address or reference script, cancel while paused or after the end, a wrong resume shift, and
  mint/burn misuse.

[`on-chain/TEST_REPORT.md`](on-chain/TEST_REPORT.md) lists every test with what it checks, whether the transaction must
be accepted or rejected, the result, and its execution cost against the per-transaction limits.

The off-chain tests pin the deployed hash and check that the JS and Aiken code compute the same NFT ids.

---

## Deploying

```bash
just -f off-chain/Justfile deploy-stream                          # Preview
CARDANO_NETWORK=preprod just -f off-chain/Justfile deploy-stream  # Preprod
just -f off-chain/Justfile sweep-streams                          # close this wallet's leftover streams
```

`deploy-stream` does four things:

1. Applies the parameters (treasury = `TREASURY_ADDRESS`, fee = 1%) and prints the script hash and address.
2. Mints test tokens if the wallet has none.
3. Runs the smoke test above.
4. Writes `off-chain/deployments/<network>.json`.

Changing the validator, the treasury or the fee changes the hash and the address. After that, update
`STREAM_PARAMS` in [`frontend/src/lib/chain.ts`](frontend/src/lib/chain.ts), the hash pinned in
[`off-chain/src/stream.test.ts`](off-chain/src/stream.test.ts), and this README.

---

## Configuration

Secrets go only in the gitignored `.env.local` files and are never sent to the browser. The tracked root `.env` holds
only `CARDANO_NETWORK`.

| File | Variable | Purpose |
|---|---|---|
| `.env` | `CARDANO_NETWORK` | `preview` (default) or `preprod` |
| `off-chain/.env.local` | `DEMETER_API_KEY_PREVIEW`, `DEMETER_API_KEY_PREPROD` (or `DEMETER_API_KEY`) | chain provider, one key per network |
| | `MNEMONIC` | the deploy / signer wallet |
| | `TREASURY_ADDRESS` | fee recipient, applied as a script parameter |
| | `TREASURY_MNEMONIC` | used by the smoke test to act as the NFT buyer |
| `frontend/.env.local` | `DEMETER_API_KEY_PREVIEW`, `DEMETER_API_KEY_PREPROD`, `DEMETER_API_KEY_MAINNET` | used by the server-side `/api/chain` proxy |
| `frontend/.env.local` | `NEXT_PUBLIC_ENABLE_MAINNET=1` | offers Mainnet in the network switch (beta, real funds; see `off-chain/deployments/mainnet.json`) |
| | `FAUCET_MNEMONIC` | optional: turns on the test-token faucet (the test-token policy's key) |

When a local devnet is running (`just -f devnet/Justfile dev`), it writes `INDEXER_URL` into `.env`, and the off-chain
code uses the devnet instead of Demeter.

See [`off-chain/.env.example`](off-chain/.env.example).

---

## License

[MIT](LICENSE)
