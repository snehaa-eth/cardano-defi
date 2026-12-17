# Stream: per-second token streaming (v1)

A sender locks a deposit at the `stream` validator. It accrues linearly between `start_time` and `end_time` to whoever
holds the stream's NFT. The holder withdraws whatever has accrued, at any time. 1% of each payout goes to the protocol
treasury. The sender can cancel, pause and resume. Selling the NFT sells the rest of the stream.

Composed from [contracts-library](https://github.com/input-output-hk/contracts-library) `v0.2.0`:
`contracts_library/vesting/linear.vested_quantity` (the accrual curve) and `contracts_library/authorization.is_authorized`
(a role is a credential: a key, a multisig or a DAO script).

## Actors

- **Sender**: locks the deposit. Authorizes Cancel, Pause and Resume. A script credential here is how "sender **or**
  DAO admin" works: the DAO's script authorizes by running as a withdraw-0 in the same transaction.
- **Holder** (the recipient): whoever holds the stream's user token. Authorizes Withdraw by spending the UTxO that holds
  the token in the same transaction. Transferring the token transfers the stream.
- **Treasury**: receives the fee. Fixed per deployment (a validator parameter), so no datum can redirect it.

## Assets

- **The streamed asset** (`token_policy`, `token_name`): any one native asset, or ada (`""`, `""`). One per stream.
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

**Accrual.** `t' = min(t, paused_at)`. `accrued(t) = 0` if `t' < cliff_time`, else
`vested_quantity(amount, start_time, end_time, t')`, which is `floor(amount × (t' − start) / (end − start))`, clamped
to `[0, amount]`. The amount already withdrawn is never stored. It is `amount − locked`, where `locked` is the quantity
of the asset in the UTxO. So Withdraw leaves the datum unchanged.

**Spend redeemers**

| | authorized by | `now` read from | rule |
|---|---|---|---|
| `Withdraw` | holder | validity lower bound | `now ≥ start_time`. `claim = accrued(now) − withdrawn > 0`. The treasury gets `floor(claim × fee_bps / 10000)`. If `amount − accrued(now) > 0`, a continuation keeps it. Otherwise the stream closes, and the reference and user tokens are both burned. |
| `Cancel` | sender | validity upper bound, capped at `end_time` and at `paused_at` if paused | `owed = accrued(now) − withdrawn`. If `owed ≤ 0` the stream closes and its reference token is burned. Otherwise the continuation has `amount = accrued(now)`, `end_time = now`, `paused_at = None` and holds at least `owed`: fully vested, so the holder can withdraw it at any time. The sender takes the rest. |
| `Pause` | sender | validity upper bound | requires `paused_at = None`. The continuation has `paused_at = Some(now)` and keeps the whole locked quantity. |
| `Resume` | sender | validity lower bound | requires `paused_at = Some(p)`. `shift = max(0, now − p)`. The continuation moves `start`, `cliff` and `end` out by `shift`, sets `paused_at = None`, and keeps the whole locked quantity. Accrued is unchanged. |

Each bound is the one that favours the holder. The holder's withdraw uses the earliest possible time, and the sender's
cancel and pause use the latest.

Cancel's `now` is capped where accrual already stopped. Without the cap, a sender could cancel an ended or paused stream
with a far upper bound, which stretches the schedule so earned funds look unearned, then Pause and Cancel again to take
the difference.

A UTxO at the script without its reference token is not a stream (funds sent there by mistake). Only Cancel by the
sender named in its datum can spend it.

**Mint redeemers**

| | rule |
|---|---|
| `MintStreams { seed, count }` | `count ≥ 1`, `seed` is spent. Exactly one reference and one user token are minted for each id `0..count−1`, and nothing else under the policy. Each reference token sits in an output at this script whose datum names its id, has a sound schedule, is not paused, holds exactly `amount` of the asset, and nothing else. |
| `BurnNfts` | every quantity under the policy is negative. A reference token can only be burned by spending its stream, so the spend rules above decide when. |

## Transactions

- **Create** (batch payroll is the same transaction with up to 5 streams): spend one wallet UTxO as the seed, mint the
  NFT pairs with `MintStreams`, pay each stream's `amount` plus its reference token to the script with its datum, and
  send each user token to its recipient.
- **Withdraw**: spend the stream with `Withdraw` and the holder's UTxO that holds the user token. Pay the tagged fee.
  On the last withdrawal, burn both tokens (`BurnNfts`).
- **Cancel**, **Pause**, **Resume**: spend the stream with the redeemer, set a finite validity range, and add the
  sender's signature.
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

## Not in v1

- Rebalance and the Settings datum.
- DAO clawback beyond Cancel by a script-credential sender.
- Updating an NFT's metadata.
