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
address are the same on each. This is v3 of the contract: split streams, Cancel and Pause capped at the stream's end, and organisation treasuries
(a multisig script as a stream's sender; see [Team Streams](#team-streams-multisig-treasuries)). **Mainnet** still runs v1
as a beta until its streams are migrated; see [Mainnet (beta)](#mainnet-beta).

| | Value |
|---|---|
| Stream script hash | `9d17646e079995c5eb6ef516f25c406044d986386a80ba26f672d320` |
| Stream NFT policy ID | `9d17646e079995c5eb6ef516f25c406044d986386a80ba26f672d320` (the same script mints the NFTs) |
| Stream script address | `addr_test1wzw3werwq7vet30tdm63dujugpsyfkvx8p4gpw3x7eedxgqstm559` |
| Treasury (receives the fee) | `addr_test1qpeuecd2d0pk4uaw6u2vupa7lu9c8f0qjwpw244xtvlv7j0kc92th8q6s9d3dum97q00westv2p9g753dwpmstrcumksx4qfhl` |
| Protocol fee | 100 bps (1%) of every withdrawal |
| Test token policy (tUSDM, tUSDCx, tDJED, tiUSD) | `d0e8da5e2bf496457281e83925b573a861d29d08be8a7dd6bc788b7d` |
| tUSDM asset name (hex) | `745553444d` |
| tUSDCx asset name (hex) | `745553444378` |
| tDJED asset name (hex) | `74444a4544` |
| tiUSD asset name (hex) | `7469555344` |
| Unparameterized validator | `stream.stream` in [`blueprint/plutus.json`](blueprint/plutus.json) |

Explorers:

- Script address on [Preview](https://preview.cardanoscan.io/address/addr_test1wzw3werwq7vet30tdm63dujugpsyfkvx8p4gpw3x7eedxgqstm559) and [Preprod](https://preprod.cardanoscan.io/address/addr_test1wzw3werwq7vet30tdm63dujugpsyfkvx8p4gpw3x7eedxgqstm559).
- Treasury on [Preview](https://preview.cardanoscan.io/address/addr_test1qpeuecd2d0pk4uaw6u2vupa7lu9c8f0qjwpw244xtvlv7j0kc92th8q6s9d3dum97q00westv2p9g753dwpmstrcumksx4qfhl) and [Preprod](https://preprod.cardanoscan.io/address/addr_test1qpeuecd2d0pk4uaw6u2vupa7lu9c8f0qjwpw244xtvlv7j0kc92th8q6s9d3dum97q00westv2p9g753dwpmstrcumksx4qfhl).

A Plutus validator has no separate deploy transaction: its script is attached to every transaction that uses it. Here
"deployed" means the parameters are fixed, which fixes the address, and the whole lifecycle has run on chain.

### On-chain smoke test

Every step below is a real transaction on each network. The run is recorded in
[`off-chain/deployments/preview.json`](off-chain/deployments/preview.json) and
[`preprod.json`](off-chain/deployments/preprod.json).

| Step | What it proves | Preview | Preprod |
|---|---|---|---|
| Create | stream funded, its NFT pair minted | [`677abad0…`](https://preview.cardanoscan.io/transaction/677abad022bb241c58bdc6cc4240097a3fcd1358d6fadd722c478af9c9f2b9e9) | [`b84461de…`](https://preprod.cardanoscan.io/transaction/b84461de1437cd044f308a4efb1a2a5cc8a6aaa8bf5635a3dd383dab65653ee8) |
| Withdraw | the NFT holder claims what has accrued, and the 1% fee goes to the treasury | [`b40a2296…`](https://preview.cardanoscan.io/transaction/b40a2296eb28aa2557289e56dd4b4cb37c01a698367c44837f8c80272c96909d) | [`af8dd7b1…`](https://preprod.cardanoscan.io/transaction/af8dd7b15a1d81e9e9c4e06758ea7ef34626290c3f2af004806e23a4e4a50a6c) |
| Pause | accrual frozen | [`6ca56ec6…`](https://preview.cardanoscan.io/transaction/6ca56ec6c65221a87d378c968abbe826ba0a2cb0d0e8eee66af04ed3b824e187) | [`36978b17…`](https://preprod.cardanoscan.io/transaction/36978b17790faf31461a4a11b879869f1c61f3af19041f33d50097f939f5862e) |
| Resume | schedule moved out by the time paused | [`64db6f5b…`](https://preview.cardanoscan.io/transaction/64db6f5b1587201e54676445e2f62c446db6d65f141f364d6bbf2a13838c5d0e) | [`f1b7c639…`](https://preprod.cardanoscan.io/transaction/f1b7c639d937560f5fb38732d6efd35ccd4e04333e973569eb3824d59eeea3a0) |
| Cancel | the earned share stays locked for the holder; the sender takes the rest | [`90e6b914…`](https://preview.cardanoscan.io/transaction/90e6b914017e39e8b792223ab5141872a2f6dc2ebdabf8d07af01b9ed207c682) | [`ee8c1958…`](https://preprod.cardanoscan.io/transaction/ee8c19586c82a5391fba8e7218d2b4ec4e6bd8f31893346ac2df184771eaa74a) |
| Transfer | the NFT is sent to another wallet (a plain payment) | [`f629a760…`](https://preview.cardanoscan.io/transaction/f629a760b825db56c99f605a9473dd9e1fba3f06ce8972877e2f6f8123b784d8) | [`2254bf0f…`](https://preprod.cardanoscan.io/transaction/2254bf0f2a893c8f49cdd01fc6dcd43a064c999d3d401024008ecdb3016e1785) |
| Holder withdraw | the **new** holder takes the rest; the NFT is burned | [`135b6eb5…`](https://preview.cardanoscan.io/transaction/135b6eb5bbad385eee43dc2de2a73afbf1c0d811febbb7d9a12eea8db9747f16) | [`bc294808…`](https://preprod.cardanoscan.io/transaction/bc294808c1acd14117353adf8871ba123248f4857d6f857cca48e3fb06569bcf) |
| Batch create | three streams and three NFTs in one transaction | [`b0eaafdb…`](https://preview.cardanoscan.io/transaction/b0eaafdb1e523adc229d826125d8ce22a291c68b451bab910ea821df918d6a73) | [`646e8618…`](https://preprod.cardanoscan.io/transaction/646e8618ebd7f5bd8e03e9b34a19d04ff3cfdefdf0601edde8bcd7e1db85b807) |
| Batch cancel ×3 | cancel before start: each stream closes and its NFT is burned | [`1da07f67…`](https://preview.cardanoscan.io/transaction/1da07f674c12fa75f3380bacd32ddfe72fe9502dc88ce3ac1eebff6f1fda0532) [`58c281a7…`](https://preview.cardanoscan.io/transaction/58c281a78f608387097ef938538bffcb934634d988032259ecde678e24864daa) [`2ef1a052…`](https://preview.cardanoscan.io/transaction/2ef1a05249b5483015ebfe214a56cf50d446d40575b1c985af96e91150b58f8e) | [`af7d656d…`](https://preprod.cardanoscan.io/transaction/af7d656d09b54d2e34ec4fcb4f054211bc701272d2d47dd986015d7207cacf15) [`699f730d…`](https://preprod.cardanoscan.io/transaction/699f730df5ea2cab088e5f13ed7ed0f4a3e38f749be5156dc71b19415514109a) [`396733b6…`](https://preprod.cardanoscan.io/transaction/396733b682b0ce8ae12ce900b255dbc34c83cff8334e337ed574dbfcd06a2955) |
| Split create | one payment split 50/30/20 between three recipients: three streams, three NFTs, one transaction | [`64d285c0…`](https://preview.cardanoscan.io/transaction/64d285c08aa5ce9e60733ff52e9323688abffd35ae36246003667abd69b09dc7) | [`8e622e06…`](https://preprod.cardanoscan.io/transaction/8e622e063ff05e8bd13c2b4636be517c4b9355aff1426efbb31bf73dffd4bd8d) |
| Split withdraw ×3 | each recipient withdraws their own share from their own UTxO | [`99b55cd5…`](https://preview.cardanoscan.io/transaction/99b55cd5d126ca4f2623ab58a8253d30ea5bf4c732bc82cccd1deab8d663a02a) [`34e6b93e…`](https://preview.cardanoscan.io/transaction/34e6b93e4779f10b571229beeec905155c21ddeb348301b711b118812b36efc5) [`ad0c922a…`](https://preview.cardanoscan.io/transaction/ad0c922ac492f1362fa102e58b586df0a6c714c0438960476b9d262b2917f606) | [`183ac712…`](https://preprod.cardanoscan.io/transaction/183ac7123a91894491891d178b947af0b8ff8955a9f1e67e8b19cc2c471fa034) [`ce5f40ad…`](https://preprod.cardanoscan.io/transaction/ce5f40ad5ac4b819b9801c5245e0bd14f04133d2e6183124f06e303d98bd992e) [`20956a62…`](https://preprod.cardanoscan.io/transaction/20956a62fc0e9563b20c2ed7be0320da26ae480dd7f06e3ea56565b6ff999c7f) |
| Split cancel | the sender cancels the whole group in one transaction; each recipient keeps what they earned | [`bef48444…`](https://preview.cardanoscan.io/transaction/bef48444df76920fb0a1c58143c4a637b94c763a783dbe2eaacd1a8ccd32d457) | [`0e402810…`](https://preprod.cardanoscan.io/transaction/0e402810c102d00d2406cf354874343f0b86d1f33114874b790688f9d590e2d2) |
| Split close | each holder's final withdrawal burns their NFT | [`4d38eefd…`](https://preview.cardanoscan.io/transaction/4d38eefd4e472c7f6923cc72097df53df8f55e4c38e4dec540575fa779229739) [`2b0a8c04…`](https://preview.cardanoscan.io/transaction/2b0a8c0488013f77ffd42c5832781a6c99f37a65b8f22e5f5a32c5f2bf3e4212) [`d505775f…`](https://preview.cardanoscan.io/transaction/d505775fed5094c3d09f7612674bfdadd115d7c609e05f33520c4c06b5e9045b) | [`ece71d3b…`](https://preprod.cardanoscan.io/transaction/ece71d3bd86d4e3c5fe5e83e26c173595e0214b63d6edf1731a9fa97ffe903b8) [`e245e52e…`](https://preprod.cardanoscan.io/transaction/e245e52e2f04e0cd56b41f5152a5c72a474662260127cb716597a8eb9b9444b2) [`129b3338…`](https://preprod.cardanoscan.io/transaction/129b3338a81811bbacae6fc08c913013fff3e804d758d2e0956ffaf2e4e8a578) |

### Team Streams (multisig treasuries)

A team is a treasury several people control, like a Safe on Ethereum. Its address is a native script,
`atLeast(M, [sig(admin₁) … sig(adminₙ)])`: anyone can fund it, and nothing leaves it without M of the N admins'
signatures. The treasury is a stream's **sender**, so pausing, resuming or cancelling its streams needs M signatures
too, and a cancel's refund can only go back to the treasury (the v3 rule above). It can also **receive** streams: the
NFT sits in the treasury, and withdrawing is a proposal like any other.

In the app (**Team Streams** in the sidebar, `/teams`). The contract, spec and SDK call a team an *organisation*:

1. **Create.** A name (with an optional description, logo and contact email, which any admin can edit later under
   Treasury → Team details; only admins see them), the admins' wallet addresses, and the threshold (a majority is suggested: 3 of 5). The app warns
   on M = N (one lost key freezes the treasury) and M = 1 (any admin acts alone). Creating it costs nothing on chain.
2. **Invite.** Each other admin gets a one-time link, valid 14 days, that only their own wallet can use. Admins sign in
   by signing a one-time message with their wallet (CIP-30 `signData`); no transaction, no funds.
3. **Propose.** Any admin builds an action (a stream, a batch, a split, a pause, a resume, a cancel, a withdraw). The
   transaction is built in their browser, the treasury paying and their wallet putting up the collateral, with a
   summary in plain English of what it does. They sign it, and it becomes a proposal. **Copy link** sends the others
   straight to it; the sidebar shows a count of proposals waiting for your signature.
4. **Sign, decline, submit.** Before an admin can sign, the app reads the transaction itself and checks it against the
   proposal (recipients, amounts, token, dates, streams touched, fee and deadline), so nobody signs on the summary's
   word alone. An admin may **Decline** instead; once too few are left to reach M, the proposal is declined. Its
   proposer may **Close** it. The server verifies every signature against the
   transaction body and merges them without changing a byte of it. Once M have signed, anyone submits.
5. **Deadlines.** A proposal's deadline is its transaction's validity bound: 24 hours on preprod and mainnet,
   5 hours on preview. The chain can't read a bound past its forecast horizon (3k/f slots: 36 hours, or 7.2 on
   preview), and refuses such a transaction at submit (`PastHorizon`). Pause and cancel take effect at the deadline
   (the contract favours the recipient), so the summary says when. A proposal that passes its deadline is **expired**; one whose treasury UTxO another
   transaction spent first is **stale**. Either shows **Rebuild**, which builds it again from its stored parameters
   for the admins to sign afresh.

Each workspace has **Treasury** (address, QR code, balances, admins and invites), **Proposals**, **Streams** (sent and
received, split groups together) and **History** (submitted transactions, with a CSV export). The top bar switches
between Personal and each team.

Teams, invites and proposals live in MongoDB (see [Configuration](#configuration)); the chain is the source of truth
for the funds and the streams. Without `MONGODB_URI` the rest of the app works and the Team Streams pages say they're
unavailable.

#### Organisation smoke test (Preprod, through the app)

A 3-of-5 treasury ([`addr_test1wzaymf4qj9…`](https://preprod.cardanoscan.io/address/addr_test1wzaymf4qj94t0f23lhqnkuvag5gydtndqfkk2qfd85hdmychgzm79)); every step but the stream to it is a proposal three admins signed in the app, which merged the signatures and
submitted. Recorded in [`off-chain/deployments/preprod-org.json`](off-chain/deployments/preprod-org.json).

| Step | What it proves | Transaction |
|---|---|---|
| Create | the treasury streams 60 tUSDM to an employee; the sender is the multisig script | [`302068b5…`](https://preprod.cardanoscan.io/transaction/302068b5377e684c6e7f1f7b441ad537ea2028febd99dba12e5f474c6876fe5e) |
| Split | 90 tUSDM split 50/30/20: three streams, three NFTs | [`3d547707…`](https://preprod.cardanoscan.io/transaction/3d5477075610982eb16ccfa3cb09f1ef0f2c162755bc7c8ed8300fc2b8519736) |
| Pause the split | the whole group paused in one transaction | [`7f09d03a…`](https://preprod.cardanoscan.io/transaction/7f09d03a39b311bbe4ccf262eb3c005aefaf8e1af9bb0fa80b5ee5debbc69c42) |
| Cancel one member | the unearned part comes back to the treasury in a tagged output | [`692cde19…`](https://preprod.cardanoscan.io/transaction/692cde199999e4a3eb1b3b3fa962fc762df91414bf34509ce3acb3754caa6ceb) |
| Stream to the org | someone streams 10 tUSDM to the treasury address; its NFT lands there (a plain transaction) | [`2a02531d…`](https://preprod.cardanoscan.io/transaction/2a02531d333251b58c029490de3c4b6524a4ebc667cd6f7ed269c1c80ccb83a6) |
| Withdraw | the treasury spends its NFT with the native script and claims what accrued | [`d1a7bd7c…`](https://preprod.cardanoscan.io/transaction/d1a7bd7cbd258146ef94a2dc83218b00cfbae18bee621aa099ee1dc01601ae55) |
| Cancel the rest | the two paused members and the single stream; every remainder back at the treasury | [`bb714e35…`](https://preprod.cardanoscan.io/transaction/bb714e3518be3e3b39587a322f453c3e5b1daec57309d9183e50ea229240dd1d) |
| Rebuild an expired proposal | a proposal left past its 90-second deadline shows expired; rebuilt, signed again, landed | [`fc0bc722…`](https://preprod.cardanoscan.io/transaction/fc0bc7224d065db9cfed448d58d081486b8c5531dcc62bcb0afc2748c14a4207) |
| Spend a shared UTxO | one of two proposals over the same treasury UTxO lands… | [`660159f3…`](https://preprod.cardanoscan.io/transaction/660159f3faab4b5d78fcab52cce7465b50b4d4bf23c86ebf2c054076602cb073) |
| Rebuild a stale proposal | …so the other shows stale; rebuilt, signed again, landed | [`18da7912…`](https://preprod.cardanoscan.io/transaction/18da7912ebf7490ffd2b16bc423186716fcf92ded793f2f48af1b3d6a816bdf4) |
| Clean up | the three test streams cancelled back to the treasury | [`6a2e572f…`](https://preprod.cardanoscan.io/transaction/6a2e572f2d626bdc1261513fa0c5ee4aafdd06e23c25079caf505223c1e5bb22) |

### Mainnet (beta)

Mainnet runs **v1** of the script, with real stablecoins: no split streams, no organisation senders, and without the
Cancel cap that v2 added. It moves to v3 when its streams are migrated. The contract has **not been audited**, so keep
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
| `Cancel` | Sender | What the holder has earned stays locked for them, fully vested. The sender takes the rest (an organisation sender: back to its own treasury, in an output tagged with the stream). If nothing is owed, the stream closes and its reference token is burned. |
| `Pause` | Sender | Freeze accrual. |
| `Resume` | Sender | Move the schedule out by the time paused. What had accrued is unchanged. |

**Senders.** A sender is a key, or a script. A script sender authorizes with a withdraw-0 from its stake credential
(a DAO, say) or, new in v3, by spending one of its own UTxOs in the same transaction: an organisation's multisig
treasury spends a treasury input, which only M of its N admins can sign for. A cancel authorized that way must return
the unearned part to the treasury, so no single admin can redirect it.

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

```bash
CARDANO_NETWORK=preprod APP_URL=http://localhost:3000 just -f off-chain/Justfile deploy-org   # the organisation smoke test
```

`deploy-org` runs the organisation smoke test with admins = `MNEMONIC` accounts 0 to 4. With `APP_URL` (the frontend
running with a `MONGODB_URI`) every step goes through the app's sign-in, invites and proposals, and it also checks
that an expired and a stale proposal can be rebuilt. It writes `off-chain/deployments/<network>-org.json`.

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
| | `MONGODB_URI` | optional: MongoDB (e.g. Atlas) for organisations; collections and indexes are created on first use. Without it, the org pages are off. On Atlas, the server's IP must be on the cluster's Network Access list |
| | `MONGODB_DB` | optional: the database name, `hyperfluid` by default |
| | `SESSION_SECRET` | 32+ random characters signing the org sign-in cookie; required in production when `MONGODB_URI` is set |

When a local devnet is running (`just -f devnet/Justfile dev`), it writes `INDEXER_URL` into `.env`, and the off-chain
code uses the devnet instead of Demeter.

See [`off-chain/.env.example`](off-chain/.env.example).

---

## License

[MIT](LICENSE)
