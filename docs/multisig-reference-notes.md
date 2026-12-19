# MeshJS/multisig: reference notes for the Hyperfluid organisation path

Studied: https://github.com/MeshJS/multisig at commit `5a7524c` (14 Oct 2026), cloned outside this repo.
These notes record what that project does, what we can reuse, and where its design and ours differ.

## 1. Licence and reuse

- **Licence: Apache-2.0** (`LICENSE.md`). There is no `NOTICE` file.
- Hyperfluid is MIT. We may copy Apache-2.0 code into an MIT project, as long as we:
  - keep a copy of the Apache-2.0 licence with the copied files;
  - keep their copyright notice at the top of each copied file;
  - mark each copied file as changed when we change it.
- Plan: write our own code by following their patterns. Copy only two small helpers, the witness merge and the witness
  filter (§4), and give each of them an attribution header.

## 2. Native script and treasury address

`src/utils/multisigSDK.ts`, `buildNativeScript` and `getScript`:

- Each signer's **payment key hash** comes from their address, through `resolvePaymentKeyHash(address)`.
- Key hashes are **sorted lexicographically** (CIP-1854), so the same admins always give the same script and the same
  address, in whatever order they were entered.
- The script is `{ type: "atLeast", required: M, scripts: [{ type: "sig", keyHash }, …] }`. Wallets with "all" or
  "any" scripts are also supported.
- `serializeNativeScript(script, stakeCredentialHash?, networkId)` returns `{ address, scriptCbor }`. The stake part is
  optional. Without it, the treasury address has no stake credential.
- Nothing goes on chain when a wallet is created. The address exists as soon as the script does.

**For us:** we follow this as it stands. `createOrg` sorts the key hashes, builds `atLeast(M, …)`, and returns
`scriptCbor`, `scriptHash` and `address`. It rejects script addresses (no payment key hash) and duplicate key hashes,
which their importer also checks.

## 3. How pending transactions and signatures are stored

They use Postgres through Prisma (`prisma/schema.prisma`) and tRPC routers (`src/server/api/routers/*`).

| Model | Fields that matter |
|---|---|
| `Wallet` | `signersAddresses[]`, `signersDescriptions[]`, `numRequiredSigners`, `scriptCbor`, `stakeCredentialHash`, `type` |
| `NewWallet` | a draft wallet during invites: the owner creates it and invited signers add their own address before the script is fixed |
| `Transaction` | `txCbor` (**the tx with the witnesses collected so far**), `txJson`, `signedAddresses[]`, `rejectedAddresses[]`, `description`, `state` (0 pending, 1 submitted), `txHash` |
| `Nonce` | `address`, `value`: the challenge for proving a wallet with signData |
| `Signable` | the same as `Transaction`, for messages signed with signData rather than transactions |

- They store **one growing tx CBOR**, not one row per signature. Each signer merges their witness into it.
- Each signer can **reject**, and `rejectedAddresses` is shown in the UI.

**For us:** the prompt's `proposals` + `signatures` split (one row per witness) is better. Each witness can be
re-verified on its own, and a rebuild clears the signatures without editing CBOR. We keep their
`signed` / `rejected` idea and add `rejected_at` to `signatures`.

## 4. How each signer signs, and how witnesses are merged and submitted

The flow is in `src/hooks/useTransaction.ts` (propose) and `components/pages/wallet/transactions/transaction-card.tsx`
(co-sign).

1. **Build.** `MeshTxBuilder`: treasury inputs through `.txIn(…)` and `.txInScript(scriptCbor)`. Change goes to the
   treasury, so **the treasury pays the fee**. The proposer **signs straight away**: creating a proposal counts as the
   first signature.
2. **Sign.** `wallet.signTx(txCbor, true)`, a CIP-30 partial sign, which returns a witness set.
3. **Merge.** `mergeSignerWitnesses` (`src/utils/txSignUtils.ts`):
   - keeps only new vkey witnesses (deduplicated by key hash);
   - **verifies each one against the body hash** (`pubKey.verify(resolveTxHash(tx), sig)`);
   - then adds them with `addVKeyWitnessSetToTransaction`, **which never re-encodes the body**.
   - Their comment records a real bug: hashing with a different serializer (core-csl instead of core-cst)
     re-encodes the body, so valid witnesses fail. **Lesson: hash and merge with the serializer that built the
     tx, and never re-serialize the body.**
4. **Filter.** `filterWitnessesToScripts` drops any vkey witness whose key isn't in the native script. Some wallets
   return extra witnesses, and the Conway ledger rejects those (`InvalidWitnessesUTXOW`).
5. **Submit.** When the number of signers reaches the threshold (`shouldSubmitMultisigTx`), **the last signer's client
   submits automatically**. `submitTxWithScriptRecovery` retries with a corrected script witness if the node reports
   a missing script.

**For us:**
- Reuse 2 to 4 as they are (verify, merge without re-encoding, filter).
- The prompt has an explicit **Submit** button and says "the submitter pays the fee". **That isn't possible.**
  - Every admin signs the whole body, fee and inputs included, so nobody can add a fee input after signing without
    breaking every signature.
  - The fee is therefore fixed when the proposal is built. It is paid either by the treasury (as the reference does)
    or by the proposer's own input, and then the proposer must sign too.
  - **I recommend the treasury pays.** Once the threshold is met, any admin, or even someone who isn't one, can press
    Submit. Submitting costs nothing extra.

## 5. Verifying signers, expiry and stale transactions, and status in the UI

- **Wallet sessions.** `pages/api/auth/wallet-session.ts`:
  - The server stores a nonce for an address.
  - The wallet signs it with `signData`.
  - `checkSignature(nonce, sig, address)` verifies it, and the nonce is **deleted after one use**.
  - A session cookie then lists the proven addresses.
  - `assertWalletAccess` checks that the session address is one of the wallet's signers.
- **Weakness, not to copy.** Their UI path `updateTransaction` accepts `signedAddresses` and `txCbor` from the client
  **without re-verifying the witnesses on the server**. Only `importTransaction` verifies them. Our server will
  re-verify every witness against the stored `tx_body_hash` and the org's admin key hashes before saving it.
- **Expiry and stale transactions: the reference has none.** Transactions carry no TTL, and a pending transaction stays
  pending until someone deletes it. If another transaction spends its inputs first, it simply fails at submit. We
  build this part ourselves:
  - `invalid_hereafter` is set to `valid_until`;
  - a proposal is **stale** if `valid_until` has passed or any of its inputs is spent;
  - **Rebuild** builds a new tx and clears its signatures.
- **Status in the UI:** a list of signers with signed / rejected / waiting, the signer count against the threshold,
  and submitted transactions with an explorer link.

## 6. What this means for Step 1, the contract (decisions for you)

**A. Our contract already accepts script senders, but in a different way from the prompt.**
- `stream.ak` authorises a `Script(hash)` sender through `authorization.is_authorized`, which uses the **withdraw-0**
  pattern: the tx must withdraw (0 ada) from the script's stake credential.
- For a native multisig this works **with no contract change**, on two conditions:
  1. the treasury's stake credential is registered once, for a 2 ada refundable deposit;
  2. every org action carries a 0 withdrawal.
- The prompt asks instead for "the tx spends an input whose payment credential is that script hash". That is just as
  secure: spending a treasury input forces the native script to run, which takes M signatures. It needs no stake
  registration and is easier to understand.
- Adding it as a **second way** to authorise (withdraw-0 **or** a spent treasury input) changes the script hash.
  - That means a v3 contract and a testnet redeploy, so the two v2 deployments from yesterday are replaced.
  - Mainnet still runs v1 either way, so it isn't affected.
- **My recommendation:** add the input rule. Org actions then need nothing set up in advance, and withdraw-0 keeps
  working for DAOs whose logic is a Plutus script.

**B. "On cancel, the remainder returns to the treasury address."**
- Today the contract doesn't say where the unearned part goes. The sender's transaction decides that.
- For an org, the M admins sign that transaction, so they have approved where the money goes, and the proposal summary
  will state it.
- If we also want the chain to enforce it, Cancel by a script sender would require the remainder to be paid to an
  address whose payment credential is the sender's.
  - Cost: a few more checks.
  - Benefit: a mistaken tx builder can't send the money elsewhere.
- **My recommendation:** enforce it, for script senders only. Key senders keep today's rule.

**C. Branch.**
- The `multisig` branch is at `5337e56`, from before split streams. Split is in `25004fe` on
  `split-multi-recepients`, and `multisig` is an ancestor of it.
- The prompt builds on split, so `multisig` should first be fast-forwarded to `25004fe`.

**D. Database (Step 2).**
- The frontend has no database today.
- Following the reference, I'd use Postgres through Prisma (Neon or Supabase both work on Vercel).
- That needs a `DATABASE_URL`, which goes in the frontend's server environment, not in the root `.env` seam.

## 7. Patterns we reuse and leave out

| Reuse | Leave out |
|---|---|
| Sorted key hashes, `atLeast` script, address from `serializeNativeScript` | Their UI (shadcn screens, layouts) |
| Nonce, then signData, then a one-time check, then a session | Governance, DRep, ballots, proxies, crowdfunds, bots, MCP, documents, vault, Discord |
| Partial `signTx`, verify against the body hash, merge without re-encoding | Trusting the signer list the client sends |
| Dropping extra witnesses before submit | Automatic submit by the last signer (we have an explicit Submit, which anyone can press) |
| Signers' reject state | Importing wallets from other tools |
| Fee paid by the treasury | |

## 8. What was built (outcome)

Decisions A to D were taken as recommended.

- **Contract (v3).** A script sender authorizes by spending one of its own UTxOs. A cancel authorized that way must
  refund the treasury in a tagged output. 19 new Aiken tests; deployed to Preview and Preprod
  (`40190a3e…`). Mainnet still runs v1.
- **SDK.** `org.ts`: `createOrg`, `treasury`, `selectTreasuryUtxos`, `pickCollateral`, `addAdminWitnesses`,
  `adminsSigned`, `STREAM_LOVELACE`. Every stream builder takes a `treasury` option, and `deploy-org` is the smoke test.
- **App.** MongoDB, with sign-in by `signData`. (Decision D first went to Postgres through Prisma; it moved to MongoDB
  Atlas at your request, with admins embedded in their org and signatures in their proposal, so each change is one
  atomic update.) Orgs, one-time invites, proposals and per-key
  signatures, each verified against the body on the server. Submit needs M signatures. Proposals can be expired,
  stale or rebuilt. The pages are `/teams`, `/teams/new`, `/teams/join` and `/teams/[id]` (renamed from `/orgs`, see section 9) (Proposals, Treasury, Streams,
  New stream, History with CSV).
- **Not built (yet).** The reject state from the table in section 7: an admin can't record "no" on a proposal; they
  just don't sign, and it expires. Also not built: changing an org's admins or threshold, which means a new treasury
  address and moving the funds and streams.
- **Learned on chain.** Each new stream takes about 7.4 ada of min-ada from the treasury (`STREAM_LOVELACE` = 8 ada in
  the selection), and a proposer's own transactions can spend their collateral UTxO, so it is picked when building.

## 9. One feature: Team Streams (Sneha's Teams and the Orgs, merged)

Sneha's commit a611d0a added **Teams**, a second front end to the same idea: approve-by-link pages, decline and close,
members by a secret kept in the browser, storage in a JSON file (off on Vercel), withdraw-0 authorization with a 2 ada
stake registration, and every request spending all of the team's UTxOs. Two menu entries for one idea confused people,
so there is now one, **Team Streams** (`/teams`), on the Orgs engine, with what Teams did better brought across:

- **The transaction is checked before anyone signs** (`lib/orgCheck.ts`, after Teams' `readRequest`). The summary is
  written by the proposer; the check reads the transaction itself and compares it with the stored action: every output
  is the treasury's change or refund, a stream of the action, a recipient's NFT, or a withdrawal's protocol fee; the
  redeemers, recipients, amounts, token, schedule, split shares, fee (at most 5 ada) and deadline must be the ones
  proposed. Sign is offered only once it passes (`orgCheck.spec.ts`).
- **Decline and close.** An admin who hasn't signed may decline; once fewer admins are left than the threshold, the
  proposal is `declined`. Its proposer may `close` it.
- **Links and the badge.** Copy link opens the team at that proposal (`/teams/<id>?p=<proposal>`); the sidebar badge
  counts open proposals your signed-in wallets haven't answered (`GET /api/teams/waiting`).

Removed: Teams' pages (`/team`, `/join/[id]`, `/r/[id]`, `/wallet-test`), its API (`/api/teams` as it was,
`/api/requests`), `lib/team.ts`, `lib/teams*.ts` and `components/team/`, and its hooks in New stream ("pay from") and
the Dashboard strip. They are in git history at a611d0a. Kept from that commit: the lanes, modal and celebration
changes, the phone tab bar without Split and Payroll (New stream links to Split there), and the chain proxy's
`accounts/` path.

Fixed on the way:

- **Teams cancel on v3** (before it was removed): a cancel that spends the team's UTxOs must return the unearned part
  tagged with the stream's out-ref, or v3 refuses it. Anyone reviving Teams' builders from history needs this.
- **Org times in whole seconds.** `buildAction` used `Date.now()` as is; a pause's `pausedAt` then differed from the
  slot-rounded upper bound the validator reads, and the pause failed. It rounds now, as the rest of the app does.
- **Transaction specs.** `*.spec.ts` in the frontend build real transactions offline and evaluate them against
  `blueprint/plutus.json` with vitest (`npm test` runs them after the node unit tests).
