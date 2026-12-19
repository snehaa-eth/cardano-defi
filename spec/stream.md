# Stream: per-second token streaming (v3: split streams, organisation treasuries)

A sender locks a deposit at the `stream` validator. It accrues linearly between `start_time` and `end_time` to whoever
holds the stream's NFT. The holder withdraws whatever has accrued, at any time. 1% of each payout goes to the protocol
treasury. The sender can cancel, pause and resume. Selling the NFT sells the rest of the stream.

Composed from [contracts-library](https://github.com/input-output-hk/contracts-library) `v0.2.0`:
`contracts_library/vesting/linear.vested_quantity` (the accrual curve) and `contracts_library/authorization.is_authorized`
(a role is a credential: a key, a multisig or a DAO script).

## Actors

- **Sender**: locks the deposit. Authorizes Cancel, Pause and Resume. A key sender signs. A script sender authorizes in
  either of two ways (see *Script senders* below):
  - **Treasury**: an organisation's native multisig (M of N admin keys) spends one of its own inputs in the same
    transaction. The ledger runs the native script, so M admins signed.
  - **Withdraw-0**: a DAO's Plutus script runs as a withdraw-0 in the same transaction.
- **Holder** (the recipient): whoever holds the stream's user token. Authorizes Withdraw by spending the UTxO that holds
  the token in the same transaction. Transferring the token transfers the stream.
- **Protocol treasury**: receives the fee. Fixed per deployment (a validator parameter), so no datum can redirect it.

## Assets

- **The streamed asset** (`token_policy`, `token_name`): any one native asset. One per stream. The validator would
  accept ada (`""`, `""`), but it counts every lovelace in the UTxO as streamed, so the ledger's minimum ada would be
  paid out with it: the SDK and the app refuse ada streams.
  The validator keeps no list of allowed assets: it streams whatever the datum names. The app offers USDM, USDCx,
  DJED and iUSD (test tokens from its faucet on Preview and Preprod).
- **The stream NFT**, a CIP-68 pair under this script's own policy (the policy id is the script hash), named by the
  stream's 28-byte `id`:
  - reference token `000643b0 ‖ id` (label 100): locked in the stream UTxO for its whole life;
  - user token `000de140 ‖ id` (label 222): held by the recipient; it is the right to withdraw.
- A stream UTxO holds the streamed asset, its reference token, and the ada its ledger minimum requires. Nothing else: a
  continuation carrying any other token is refused.

`id = blake2b_224([i, seed.output_index] ‖ seed.transaction_id)`: the `i`-th stream minted with a seed UTxO that the
minting transaction spends. A seed can be spent once, so every id is unique. `i` and the index are single bytes
(0..255).

## Validator `stream(treasury: Address, fee_bps: Int)`

One script with two purposes: `spend` guards the stream UTxOs, `mint` mints and burns their NFTs. `fee_bps = 100` is
1%. Times are POSIX milliseconds.

**Datum** (inline, required). It has the CIP-68 shape, so wallets read the NFT's name and image from the reference
token's UTxO:

| field | meaning |
|---|---|
| `metadata` | CIP-68 metadata map (name, image, description). Never read by the validator; carried over unchanged |
| `version` | CIP-68 version. Carried over unchanged |
| `stream.sender` | `Credential`: authorizes Cancel, Pause, Resume |
| `stream.nft` | the stream's id |
| `stream.token_policy`, `stream.token_name` | the streamed asset |
| `stream.amount` | the deposit, in the asset's base units |
| `stream.start_time`, `cliff_time`, `end_time` | the schedule, `start ≤ cliff ≤ end`, `start < end` |
| `stream.paused_at` | `None` while streaming, `Some(t)` while paused |
| `stream.group` | `Some(group_id)` when the stream is one share of a split stream, `None` otherwise. Carried over unchanged |
| `stream.share_bps` | the stream's share of its group in basis points (10000 = 100%); 10000 when `group = None`. Carried over unchanged |

**Accrual.** `t' = min(t, paused_at)`. `accrued(t) = 0` if `t' < cliff_time`, else
`vested_quantity(amount, start_time, end_time, t')`, which is `floor(amount × (t' − start) / (end − start))`, clamped
to `[0, amount]`. The amount already withdrawn is never stored. It is `amount − locked`, where `locked` is the quantity
of the asset in the UTxO. So Withdraw leaves the datum unchanged.

**Spend redeemers**

| | authorized by | `now` read from | rule |
|---|---|---|---|
| `Withdraw` | holder | validity lower bound | `now ≥ start_time`. `claim = accrued(now) − withdrawn > 0`. The treasury gets `floor(claim × fee_bps / 10000)`. If `amount − accrued(now) > 0`, a continuation keeps it. Otherwise the stream closes, and the reference and user tokens are both burned. |
| `Cancel` | sender | validity upper bound, capped at `end_time` and at `paused_at` if paused | `owed = accrued(now) − withdrawn`. If `owed ≤ 0` the stream closes and its reference token is burned. Otherwise the continuation has `amount = accrued(now)`, `end_time = now`, `paused_at = None` and holds at least `owed`: fully vested, so the holder can withdraw it at any time. The sender takes the rest; a treasury sender takes it at its own credential, tagged (see *Script senders*). |
| `Pause` | sender | validity upper bound, capped at `end_time` | requires `paused_at = None`. The continuation has `paused_at = Some(now)` and keeps the whole locked quantity. |
| `Resume` | sender | validity lower bound | requires `paused_at = Some(p)`. `shift = max(0, now − p)`. The continuation moves `start`, `cliff` and `end` out by `shift`, sets `paused_at = None`, and keeps the whole locked quantity. Accrued is unchanged. |
| `Handover { to }` | sender | (no time read) | `to ≠ Script(own hash)`. The continuation is the same datum with `sender = to`, and keeps the whole locked quantity: deposit, schedule, pause, group and holder are unchanged. An organisation whose admins changed (a new native script, so a new treasury address) uses it to give its streams to its new treasury, in the same transaction as the move. |

Each bound is the one that favours the holder. The holder's withdraw uses the earliest possible time, and the sender's
cancel and pause use the latest.

Cancel's `now` is capped where accrual already stopped. Without the cap, a sender could cancel an ended or paused stream
with a far upper bound, which stretches the schedule so earned funds look unearned, then Pause and Cancel again to take
the difference.

A UTxO at the script without its reference token is not a stream (funds sent there by mistake). Only Cancel by the
sender named in its datum can spend it.

**Script senders**

`sender_ok` holds when `authorization.is_authorized(sender, extra_signatories, withdrawals)` holds (a signature, or a
withdraw-0 for a script), **or** when `sender = Script(h)`, `h` is not this script's own hash, and the transaction spends
an input whose payment credential is `Script(h)`. The own-hash exclusion matters: every stream action spends a stream
input, so a datum naming the stream script as sender would otherwise let anyone act on it.

When Cancel is authorized through a treasury input, the unearned part (`in_qty − max(owed, 0)`, all of it on a closing
cancel) must be paid to outputs whose payment credential is the sender's, each tagged with the inline datum
`OutputReference` of the stream it settles, as fee outputs are. The stake part of that address is free. The admins can't
route the remainder to one of themselves, and in a group cancel each stream needs its own refund. A withdraw-0 sender is
not held to this rule: its Plutus script may have no spend handler, and funds paid to its credential could be lost; its
own script decides where the remainder goes.

An organisation that holds a stream's user token is its holder like any wallet: spending the treasury UTxO that holds the
token (M of N signatures) authorizes Withdraw.

**Mint redeemers**

| | rule |
|---|---|
| `MintStreams { seed, count }` | `count ≥ 1`, `seed` is spent. Exactly one reference and one user token are minted for each id `0..count−1`, and nothing else under the policy. Each reference token sits in an output at this script whose datum names its id, has a sound schedule, is not paused, holds exactly `amount` of the asset, and nothing else. The streams, in id order, are either all ungrouped (`group = None`, `share_bps = 10000`: single streams or a batch) or one split stream, as below. |
| `BurnNfts` | every quantity under the policy is negative. A reference token can only be burned by spending its stream, so the spend rules above decide when. |

### Split streams

A split stream is one payment streamed to up to 3 recipients, each with their own share: for example 3,000 USDM over
30 days split 50/30/20. It is a **group** of 1 to 3 ordinary streams minted together by one `MintStreams`, each with
its own UTxO and its own NFT pair, so recipients never contend for one UTxO and each withdraws on their own.

`group_id = blake2b_224([seed.output_index] ‖ seed.transaction_id)`: the id preimage without the stream byte, so a
group id is never a stream id.

The mint accepts a group only if, with `total` the sum of the members' amounts:

- every member has `group = Some(group_id(seed))`, and there are at most 3;
- every `share_bps > 0`, and the shares sum to exactly 10000;
- every member has the first member's sender, token, `start_time`, `cliff_time` and `end_time`;
- every member after the first has `amount = floor(total × share_bps / 10000)`. The first member gets the rest, so the
  rounding remainder goes to the first recipient and the amounts add up to `total` exactly.

The spend rules are the same for every stream, grouped or not: the holder of a member's user token withdraws from that
member's UTxO only. The sender pauses, resumes or cancels the whole group, or part of it, in one transaction; each
member is checked on its own, and the anti-merge rule gives each its own continuation. Duplicate recipients are
refused off-chain: the validator never knows the recipient, which is whoever holds the user token.

## Transactions

- **Create** (batch payroll is the same transaction with up to 5 streams): spend one wallet UTxO as the seed, mint the
  NFT pairs with `MintStreams`, pay each stream's `amount` plus its reference token to the script with its datum, and
  send each user token to its recipient.
- **Withdraw**: spend the stream with `Withdraw` and the holder's UTxO that holds the user token. Pay the tagged fee.
  On the last withdrawal, burn both tokens (`BurnNfts`).
- **Split**: a Create whose streams form a group (above). One transaction, up to 3 recipients.
- **Cancel**, **Pause**, **Resume**: spend the stream (or every live member of a group) with the redeemer, set a finite
  validity range, and authorize as the sender: its signature, a withdraw-0, or (an organisation) a spent treasury input
  with the native script and M admin signatures. An organisation's Cancel pays each stream's unearned part back to the
  treasury in an output tagged with that stream's `OutputReference`.
- **Handover**: spend the stream (or several) with `Handover { to }`, authorize as the current sender, and pay each
  continuation with only `sender` changed. A team changing admins spends its old treasury's inputs, hands every running
  stream to the new treasury, and moves the rest of its funds there, in one transaction the old admins sign.
- **Transfer**: an ordinary payment of the user token. No script runs.

## Invariants

1. Before `start_time`, or before `cliff_time`, Withdraw pays nothing.
2. The holder never receives more than `accrued(now)` in total. Cancel never takes back what has accrued, in one
   transaction or over several: it stays locked for the holder, fully vested once the cancel's `now` has passed.
3. Only the current holder of the user token can withdraw.
4. The treasury receives exactly the fee on every payout. Each fee output carries the inline datum `OutputReference` of
   the stream it settles, so two streams in one transaction can never be paid by the same output.
5. Every stream UTxO holds exactly one reference token, its own. Continuations stay at the same full address, carry the
   expected datum, and hold the full remainder. With unique reference tokens one output can never stand in for two
   streams; the library's anti-merge rule (`k` continuations for `k` matching inputs) is kept as well.
6. Every stream NFT was minted together with a funded stream, and each id is minted once.
7. Pause freezes accrual. Resume restores it with the same rate and moves the end out by the paused time.
8. No sender action, on one stream or on a group, lowers what a holder has earned (`accrued(now) − withdrawn`) at the
   time it lands.
9. A group's amounts add up to its total, its shares to 10000, and every member streams the same token on the same
   schedule from the same sender.
10. An organisation acts only with M of its N admin signatures (a spent treasury input), never through the stream
    script's own inputs, and on Cancel its unearned remainder returns to the treasury's credential, one tagged output per
    stream.
11. Handover changes the sender and nothing else: no funds move and no holder's accrual changes.

## Not in v1

- Rebalance and the Settings datum.
- DAO clawback beyond Cancel by a script-credential sender.
- Org membership, proposals and signature collection: off chain (the app and SDK). The contract sees only the
  treasury's credential.
- Updating an NFT's metadata.
