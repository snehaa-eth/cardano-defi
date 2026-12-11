use aiken/collection/dict
use aiken/collection/list
use aiken/interval
use cardano/address.{Address, Script, VerificationKey}
use cardano/assets.{PolicyId}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction, find_input,
  placeholder,
}
use contracts_library/authorization
use stream/helpers.{
  accrued, continues, fee_on, holds, is_clean, locked, lower_time, nft_id,
  paid_to, ref_name, schedule_ok, upper_time, user_name,
}
use stream/types.{
  BurnNfts, Cancel, MintStreams, NftRedeemer, Pause, Resume, StreamDatum,
  StreamRedeemer, StreamState, Withdraw,
}

// The stream validator: a deposit that accrues to its recipient by the second.
// One script, two purposes:
//   spend  guards each stream UTxO (Withdraw, Cancel, Pause, Resume)
//   mint   mints each stream's NFT: the CIP-68 reference token (100), locked
//          in the stream UTxO, and the user token (222). Whoever holds the user
//          token is the recipient, so the stream moves with it.
// The policy id is this script's hash, which is also the payment credential of
// the stream address.
//
// Parameters are fixed per deployment so no datum can redirect the fee:
//   treasury  receives the fee on every payout
//   fee_bps   100 = 1%
// See spec/stream.md for the rules and the invariants they keep.
validator stream(treasury: Address, fee_bps: Int) {
  spend(
    datum: Option<StreamState>,
    redeemer: StreamRedeemer,
    own_ref: OutputReference,
    self: Transaction,
  ) {
    expect Some(state) = datum
    let d = state.stream
    let  
        Transaction {
          inputs,
          outputs,
          mint,
          validity_range,
          extra_signatories,
          withdrawals,
          ..
        }
      = self
    expect Some(own_input) = find_input(inputs, own_ref)
    let own = own_input.output
    expect InlineDatum(_) = own.datum
    expect Script(policy) = own.address.payment_credential
    let ref_nft = ref_name(d.nft)
    let user_nft = user_name(d.nft)
    let sender_ok = fn() {
      authorization.is_authorized(d.sender, extra_signatories, withdrawals)
    }

    if assets.quantity_of(own.value, policy, ref_nft) != 1 {
      // Not a stream (no reference token): funds sent here by mistake. Only
      // the sender named in the datum may take them back.
      redeemer == Cancel && sender_ok()
    } else {
      let in_qty = locked(d, own.value)
      let withdrawn = d.amount - in_qty
      let carry = fn(next: StreamDatum, required: Int) {
        continues(
          own,
          inputs,
          outputs,
          InlineDatum(StreamState { ..state, stream: next }),
          d,
          required,
          policy,
        )
      }
      when redeemer is {
        // The NFT holder takes what has accrued; the rest stays locked under
        // the same datum. `now` is the earliest the tx can land. The last
        // withdrawal closes the stream and burns both tokens.
        Withdraw -> {
          expect holds(inputs, policy, user_nft)
          expect schedule_ok(d)
          let now = lower_time(validity_range)
          expect now >= d.start_time
          let vested = accrued(d, now)
          let claim = vested - withdrawn
          expect claim > 0
          let remainder = d.amount - vested
          let fee = fee_on(claim, fee_bps)
          and {
            if remainder <= 0 {
              and {
                assets.quantity_of(mint, policy, ref_nft) == -1,
                assets.quantity_of(mint, policy, user_nft) == -1,
              }
            } else {
              continues(own, inputs, outputs, own.datum, d, remainder, policy)
            },
            fee == 0 || paid_to(outputs, treasury, own_ref, d) >= fee,
          }
        }
        // The sender stops the stream at `now`, the latest the tx can land, so
        // the holder is never shorted. What the holder earned stays locked
        // for them (the schedule ends at `now`, fully vested); the sender
        // takes the rest. With nothing owed the stream closes.
        Cancel -> {
          expect sender_ok()
          let now = upper_time(validity_range)
          let vested = accrued(d, now)
          let owed = vested - withdrawn
          if owed <= 0 {
            assets.quantity_of(mint, policy, ref_nft) == -1
          } else {
            carry(
              StreamDatum {
                ..d,
                amount: vested,
                end_time: now,
                paused_at: None,
              },
              owed,
            )
          }
        }
        // Freeze accrual at the latest the tx can land. No funds move.
        Pause -> {
          expect sender_ok()
          expect None = d.paused_at
          carry(
            StreamDatum { ..d, paused_at: Some(upper_time(validity_range)) },
            in_qty,
          )
        }
        // Restart with the same rate: the schedule moves out by the time
        // paused, so what had accrued is unchanged.
        Resume -> {
          expect sender_ok()
          expect Some(p) = d.paused_at
          let now = lower_time(validity_range)
          let shift = if now > p {
            now - p
          } else {
            0
          }
          carry(
            StreamDatum {
              ..d,
              start_time: d.start_time + shift,
              cliff_time: d.cliff_time + shift,
              end_time: d.end_time + shift,
              paused_at: None,
            },
            in_qty,
          )
        }
      }
    }
  }

  mint(redeemer: NftRedeemer, policy: PolicyId, self: Transaction) {
    let minted = assets.tokens(self.mint, policy)
    when redeemer is {
      BurnNfts -> list.all(dict.values(minted), fn(q) { q < 0 })
      // `count` NFT pairs from one spent seed, each reference token locked in
      // a well-formed, fully funded stream at this script.
      MintStreams { seed, count } -> {
        let ids = list.map(list.range(0, count - 1), fn(i) { nft_id(seed, i) })
        let expected = list.foldl(
          ids,
          assets.zero,
          fn(id, acc) {
            acc
              |> assets.add(policy, ref_name(id), 1)
              |> assets.add(policy, user_name(id), 1)
          },
        )
        and {
          count >= 1,
          find_input(self.inputs, seed) != None,
          minted == assets.tokens(expected, policy),
          list.all(ids, fn(id) { funds_stream(self.outputs, policy, id) }),
        }
      }
    }
  }

  else(_) {
    fail
  }
}

/// An output at this script holds the reference token of stream `id`, under a
/// datum for that stream with a sound schedule, and exactly its amount.
fn funds_stream(outputs: List<Output>, policy: PolicyId, id: ByteArray) -> Bool {
  list.any(
    outputs,
    fn(o) {
      if and {
        o.address.payment_credential == Script(policy),
        assets.quantity_of(o.value, policy, ref_name(id)) == 1,
      } {
        expect InlineDatum(raw) = o.datum
        expect state: StreamState = raw
        let d = state.stream
        and {
          d.nft == id,
          schedule_ok(d),
          d.paused_at == None,
          locked(d, o.value) == d.amount,
          is_clean(o, d, policy),
        }
      } else {
        False
      }
    },
  )
}

// --------------------------------- TESTS --------------------------------------
// 1,000 USDM (6 decimals) over 30 days, 1% fee. Times in ms. The script hash
// doubles as the NFT policy id.

const day = 86_400_000

const t0 = 1_767_225_600_000

const usdm_policy = #"c48cbb3d5e57ed56e276bc45f99ab39abe94e6cd7ac39fb402da47ad"

const usdm_name = "USDM"

const sender_key = #"11111111111111111111111111111111111111111111111111111111"

const recipient_key =
  #"22222222222222222222222222222222222222222222222222222222"

const buyer_key = #"66666666666666666666666666666666666666666666666666666666"

const treasury_key = #"33333333333333333333333333333333333333333333333333333333"

const script_hash = #"44444444444444444444444444444444444444444444444444444444"

const fee_bps = 100

fn treasury() -> Address {
  address.from_verification_key(treasury_key)
}

fn wallet(key: ByteArray) -> Address {
  address.from_verification_key(key)
}

fn script_address() -> Address {
  address.from_script(script_hash)
}

fn ref(i: Int) -> OutputReference {
  OutputReference {
    transaction_id: #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    output_index: i,
  }
}

fn seed(i: Int) -> OutputReference {
  OutputReference {
    transaction_id: #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    output_index: i,
  }
}

fn base() -> StreamDatum {
  StreamDatum {
    sender: VerificationKey(sender_key),
    nft: nft_id(seed(0), 0),
    token_policy: usdm_policy,
    token_name: usdm_name,
    amount: 1_000_000_000,
    start_time: t0,
    cliff_time: t0,
    end_time: t0 + 30 * day,
    paused_at: None,
  }
}

fn state(d: StreamDatum) -> StreamState {
  let name: Data = "Hyperfluid stream"
  let metadata: Data = [Pair("name", name)]
  StreamState { metadata, version: 1, stream: d }
}

fn usdm(qty: Int) -> assets.Assets {
  assets.from_lovelace(2_000_000) |> assets.add(usdm_policy, usdm_name, qty)
}

fn stream_value(d: StreamDatum, qty: Int) -> assets.Assets {
  usdm(qty) |> assets.add(script_hash, ref_name(d.nft), 1)
}

/// A stream UTxO of `d` holding `qty`; also how a continuation must look.
fn continuation(d: StreamDatum, qty: Int) -> Output {
  Output {
    address: script_address(),
    value: stream_value(d, qty),
    datum: InlineDatum(state(d)),
    reference_script: None,
  }
}

fn stream_input(i: Int, d: StreamDatum, qty: Int) -> Input {
  Input { output_reference: ref(i), output: continuation(d, qty) }
}

/// A wallet UTxO of `key` holding the stream's user token: the holder.
fn holder(key: ByteArray, d: StreamDatum) -> Input {
  Input {
    output_reference: ref(9),
    output: Output {
      address: wallet(key),
      value: assets.from_lovelace(2_000_000)
        |> assets.add(script_hash, user_name(d.nft), 1),
      datum: NoDatum,
      reference_script: None,
    },
  }
}

fn wallet_input(r: OutputReference, key: ByteArray) -> Input {
  Input {
    output_reference: r,
    output: Output {
      address: wallet(key),
      value: assets.from_lovelace(50_000_000),
      datum: NoDatum,
      reference_script: None,
    },
  }
}

/// A payout tagged with the stream it settles.
fn tagged(to: Address, i: Int, qty: Int) -> Output {
  let tag: Data = ref(i)
  Output {
    address: to,
    value: usdm(qty),
    datum: InlineDatum(tag),
    reference_script: None,
  }
}

fn untagged(to: Address, qty: Int) -> Output {
  Output {
    address: to,
    value: usdm(qty),
    datum: NoDatum,
    reference_script: None,
  }
}

fn tx(
  inputs: List<Input>,
  outputs: List<Output>,
  from: Int,
  to: Int,
  signer: ByteArray,
) -> Transaction {
  Transaction {
    ..placeholder,
    inputs,
    outputs,
    validity_range: interval.between(from, to),
    extra_signatories: [signer],
  }
}

fn burning(t: Transaction, names: List<ByteArray>) -> Transaction {
  Transaction {
    ..t,
    mint: list.foldl(
      names,
      assets.zero,
      fn(n, acc) { assets.add(acc, script_hash, n, -1) },
    ),
  }
}

fn run(d: StreamDatum, r: StreamRedeemer, i: Int, t: Transaction) -> Bool {
  stream.spend(treasury(), fee_bps, Some(state(d)), r, ref(i), t)
}

fn run_mint(r: NftRedeemer, t: Transaction) -> Bool {
  stream.mint(treasury(), fee_bps, r, script_hash, t)
}

// ---- NFT id ----

test nft_id_matches_offchain() {
  // Same vector in off-chain/src/stream.test.ts.
  and {
    nft_id(seed(3), 0) == #"c339463d132294ae7577a3ea4517cd97829cbc46610e311570405b59",
    nft_id(seed(3), 1) == #"15c1d10b6622591a3ab09b12485f910bccf74fc57cca805bee7fbe56",
  }
}

test nft_id_rejects_index_over_255() fail {
  nft_id(seed(256), 0) == #""
}

// ---- accrual ----

test accrued_is_linear_and_clamped() {
  let d = base()
  and {
    accrued(d, t0 - 1) == 0,
    accrued(d, t0 + 15 * day) == 500_000_000,
    accrued(d, t0 + 30 * day) == 1_000_000_000,
    accrued(d, t0 + 99 * day) == 1_000_000_000,
  }
}

test accrued_matches_the_frontend_figure() {
  // 10.26504 days into 30: the UI's 342.17 USDM.
  accrued(base(), t0 + 886_899_456) == 342_168_000
}

test cliff_accrues_nothing() {
  let d = StreamDatum { ..base(), cliff_time: t0 + 7 * day }
  accrued(d, t0 + 3 * day) == 0 && accrued(d, t0 + 7 * day) == 233_333_333
}

// ---- mint ----

/// A transaction minting `count` pairs from seed(0); `qty` user tokens each.
fn mint_tx(count: Int, outputs: List<Output>, qty: Int) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [wallet_input(seed(0), sender_key)],
    outputs,
    mint: list.foldl(
      list.range(0, count - 1),
      assets.zero,
      fn(i, acc) {
        acc
          |> assets.add(script_hash, ref_name(nft_id(seed(0), i)), 1)
          |> assets.add(script_hash, user_name(nft_id(seed(0), i)), qty)
      },
    ),
  }
}

fn one() -> NftRedeemer {
  MintStreams { seed: seed(0), count: 1 }
}

test mint_one_stream() {
  let d = base()
  run_mint(one(), mint_tx(1, [continuation(d, d.amount)], 1))
}

test mint_batch_of_two_from_one_seed() {
  let d0 = base()
  let d1 = StreamDatum {
    ..base(),
    nft: nft_id(seed(0), 1),
    amount: 400_000_000,
  }
  run_mint(
    MintStreams { seed: seed(0), count: 2 },
    mint_tx(2, [continuation(d0, d0.amount), continuation(d1, d1.amount)], 1),
  )
}

test mint_batch_missing_a_stream_fails() fail {
  let d0 = base()
  run_mint(
    MintStreams { seed: seed(0), count: 2 },
    mint_tx(2, [continuation(d0, d0.amount)], 1),
  )
}

test mint_zero_streams_fails() fail {
  run_mint(MintStreams { seed: seed(0), count: 0 }, placeholder)
}

test mint_without_spending_seed_fails() fail {
  let d = base()
  let t = Transaction {
    ..mint_tx(1, [continuation(d, d.amount)], 1),
    inputs: [wallet_input(ref(7), sender_key)],
  }
  run_mint(one(), t)
}

test mint_two_user_tokens_fails() fail {
  let d = base()
  run_mint(one(), mint_tx(1, [continuation(d, d.amount)], 2))
}

test mint_ref_token_elsewhere_fails() fail {
  let d = base()
  let elsewhere = Output {
    ..continuation(d, d.amount),
    address: wallet(sender_key),
  }
  run_mint(one(), mint_tx(1, [elsewhere], 1))
}

test mint_underfunded_stream_fails() fail {
  let d = base()
  run_mint(one(), mint_tx(1, [continuation(d, d.amount - 1)], 1))
}

test mint_bad_schedule_fails() fail {
  let d = StreamDatum { ..base(), end_time: t0 - 1 }
  run_mint(one(), mint_tx(1, [continuation(d, d.amount)], 1))
}

test mint_extra_id_fails() fail {
  // Count says one, but a second pair (id 1) is minted too.
  let d = base()
  run_mint(one(), mint_tx(2, [continuation(d, d.amount)], 1))
}

test burn_user_token() {
  run_mint(BurnNfts, burning(placeholder, [user_name(base().nft)]))
}

test burn_redeemer_cannot_mint() fail {
  let t = Transaction {
    ..placeholder,
    mint: assets.from_asset(script_hash, user_name(base().nft), 1),
  }
  run_mint(BurnNfts, t)
}

// ---- withdraw ----

test withdraw_before_start_fails() fail {
  let d = base()
  run(
    d,
    Withdraw,
    0,
    tx(
      [stream_input(0, d, d.amount), holder(recipient_key, d)],
      [continuation(d, d.amount)],
      t0 - day,
      t0 - day + 600_000,
      recipient_key,
    ),
  )
}

test withdraw_during_cliff_fails() fail {
  let d = StreamDatum { ..base(), cliff_time: t0 + 7 * day }
  let now = t0 + 3 * day
  run(
    d,
    Withdraw,
    0,
    tx(
      [stream_input(0, d, d.amount), holder(recipient_key, d)],
      [continuation(d, d.amount)],
      now,
      now + 600_000,
      recipient_key,
    ),
  )
}

test withdraw_halfway_pays_half_minus_fee() {
  let d = base()
  let now = t0 + 15 * day
  run(
    d,
    Withdraw,
    0,
    tx(
      [stream_input(0, d, d.amount), holder(recipient_key, d)],
      [
        continuation(d, 500_000_000),
        untagged(wallet(recipient_key), 495_000_000),
        tagged(treasury(), 0, 5_000_000),
      ],
      now,
      now + 600_000,
      recipient_key,
    ),
  )
}

test withdraw_short_fee_fails() fail {
  let d = base()
  let now = t0 + 15 * day
  run(
    d,
    Withdraw,
    0,
    tx(
      [stream_input(0, d, d.amount), holder(recipient_key, d)],
      [continuation(d, 500_000_000), tagged(treasury(), 0, 4_999_999)],
      now,
      now + 600_000,
      recipient_key,
    ),
  )
}

test withdraw_over_accrued_fails() fail {
  let d = base()
  let now = t0 + 15 * day
  run(
    d,
    Withdraw,
    0,
    tx(
      [stream_input(0, d, d.amount), holder(recipient_key, d)],
      [continuation(d, 499_999_999), tagged(treasury(), 0, 5_000_000)],
      now,
      now + 600_000,
      recipient_key,
    ),
  )
}

test withdraw_without_nft_fails() fail {
  // Signed by the original recipient, but the NFT is not in the inputs.
  let d = base()
  let now = t0 + 15 * day
  run(
    d,
    Withdraw,
    0,
    tx(
      [stream_input(0, d, d.amount)],
      [continuation(d, 500_000_000), tagged(treasury(), 0, 5_000_000)],
      now,
      now + 600_000,
      recipient_key,
    ),
  )
}

test withdraw_by_new_holder_after_transfer() {
  // The NFT was sold: the buyer, now holding it, withdraws.
  let d = base()
  let now = t0 + 15 * day
  run(
    d,
    Withdraw,
    0,
    tx(
      [stream_input(0, d, d.amount), holder(buyer_key, d)],
      [continuation(d, 500_000_000), tagged(treasury(), 0, 5_000_000)],
      now,
      now + 600_000,
      buyer_key,
    ),
  )
}

test second_withdraw_pays_only_the_new_accrual() {
  // 500 already taken; at day 21, 700 has accrued: 200 more, fee 2.
  let d = base()
  let now = t0 + 21 * day
  run(
    d,
    Withdraw,
    0,
    tx(
      [stream_input(0, d, 500_000_000), holder(recipient_key, d)],
      [continuation(d, 300_000_000), tagged(treasury(), 0, 2_000_000)],
      now,
      now + 600_000,
      recipient_key,
    ),
  )
}

test final_withdraw_burns_the_nft() {
  let d = base()
  let now = t0 + 31 * day
  let t = tx(
    [stream_input(0, d, 300_000_000), holder(recipient_key, d)],
    [tagged(treasury(), 0, 3_000_000)],
    now,
    now + 600_000,
    recipient_key,
  )
  run(d, Withdraw, 0, burning(t, [ref_name(d.nft), user_name(d.nft)]))
}

test final_withdraw_keeping_the_nft_fails() fail {
  let d = base()
  let now = t0 + 31 * day
  run(
    d,
    Withdraw,
    0,
    tx(
      [stream_input(0, d, 300_000_000), holder(recipient_key, d)],
      [tagged(treasury(), 0, 3_000_000)],
      now,
      now + 600_000,
      recipient_key,
    ),
  )
}

test final_withdraw_burning_only_the_ref_fails() fail {
  // The holder's user token must burn with the reference token.
  let d = base()
  let now = t0 + 31 * day
  let t = tx(
    [stream_input(0, d, 300_000_000), holder(recipient_key, d)],
    [tagged(treasury(), 0, 3_000_000)],
    now,
    now + 600_000,
    recipient_key,
  )
  run(d, Withdraw, 0, burning(t, [ref_name(d.nft)]))
}

test junk_token_on_continuation_fails() fail {
  let d = base()
  let now = t0 + 15 * day
  let junk_policy = #"77777777777777777777777777777777777777777777777777777777"
  let junk = Output {
    ..continuation(d, 500_000_000),
    value: stream_value(d, 500_000_000) |> assets.add(junk_policy, "JUNK", 1),
  }
  run(
    d,
    Withdraw,
    0,
    tx(
      [stream_input(0, d, d.amount), holder(recipient_key, d)],
      [junk, tagged(treasury(), 0, 5_000_000)],
      now,
      now + 600_000,
      recipient_key,
    ),
  )
}

test continuation_without_ref_token_fails() fail {
  let d = base()
  let now = t0 + 15 * day
  let bare = Output { ..continuation(d, 500_000_000), value: usdm(500_000_000) }
  run(
    d,
    Withdraw,
    0,
    tx(
      [stream_input(0, d, d.amount), holder(recipient_key, d)],
      [bare, tagged(treasury(), 0, 5_000_000)],
      now,
      now + 600_000,
      recipient_key,
    ),
  )
}

test two_streams_one_fee_output_fails() fail {
  // Stream 1 can't count the fee output tagged for stream 0.
  let d0 = base()
  let d1 = StreamDatum { ..base(), nft: nft_id(seed(0), 1) }
  let now = t0 + 15 * day
  run(
    d1,
    Withdraw,
    1,
    tx(
      [
        stream_input(0, d0, d0.amount),
        stream_input(1, d1, d1.amount),
        holder(recipient_key, d0),
        Input { ..holder(recipient_key, d1), output_reference: ref(8) },
      ],
      [
        continuation(d0, 500_000_000),
        continuation(d1, 500_000_000),
        tagged(treasury(), 0, 5_000_000),
      ],
      now,
      now + 600_000,
      recipient_key,
    ),
  )
}

test two_streams_each_tagged() {
  // The same batch, with a fee output for each stream: stream 1 passes.
  let d0 = base()
  let d1 = StreamDatum { ..base(), nft: nft_id(seed(0), 1) }
  let now = t0 + 15 * day
  run(
    d1,
    Withdraw,
    1,
    tx(
      [
        stream_input(0, d0, d0.amount),
        stream_input(1, d1, d1.amount),
        holder(recipient_key, d0),
        Input { ..holder(recipient_key, d1), output_reference: ref(8) },
      ],
      [
        continuation(d0, 500_000_000),
        continuation(d1, 500_000_000),
        tagged(treasury(), 0, 5_000_000),
        tagged(treasury(), 1, 5_000_000),
      ],
      now,
      now + 600_000,
      recipient_key,
    ),
  )
}

// ---- cancel ----

fn cancelled(d: StreamDatum, now: Int, vested: Int) -> StreamDatum {
  StreamDatum { ..d, amount: vested, end_time: now, paused_at: None }
}

test cancel_by_non_sender_fails() fail {
  let d = base()
  let now = t0 + 15 * day
  run(
    d,
    Cancel,
    0,
    tx(
      [stream_input(0, d, d.amount), holder(recipient_key, d)],
      [continuation(cancelled(d, now, 500_000_000), 500_000_000)],
      now - 600_000,
      now,
      recipient_key,
    ),
  )
}

test cancel_halfway_keeps_earned_for_holder() {
  // Day 15: the 500 earned stays locked for the holder, fully vested; the
  // sender takes the other 500.
  let d = base()
  let now = t0 + 15 * day
  let next = cancelled(d, now, 500_000_000)
  and {
    accrued(next, now) == 500_000_000,
    accrued(next, now + 99 * day) == 500_000_000,
    run(
      d,
      Cancel,
      0,
      tx(
        [stream_input(0, d, d.amount)],
        [
          continuation(next, 500_000_000),
          untagged(wallet(sender_key), 500_000_000),
        ],
        now - 600_000,
        now,
        sender_key,
      ),
    ),
  }
}

test withdraw_after_cancel_pays_the_rest() {
  // After that cancel the holder takes the 500 (less 1%), and the stream
  // closes.
  let d = cancelled(base(), t0 + 15 * day, 500_000_000)
  let now = t0 + 16 * day
  let t = tx(
    [stream_input(0, d, 500_000_000), holder(recipient_key, d)],
    [tagged(treasury(), 0, 5_000_000)],
    now,
    now + 600_000,
    recipient_key,
  )
  run(d, Withdraw, 0, burning(t, [ref_name(d.nft), user_name(d.nft)]))
}

test cancel_shorting_the_holder_fails() fail {
  let d = base()
  let now = t0 + 15 * day
  run(
    d,
    Cancel,
    0,
    tx(
      [stream_input(0, d, d.amount)],
      [continuation(cancelled(d, now, 500_000_000), 400_000_000)],
      now - 600_000,
      now,
      sender_key,
    ),
  )
}

test cancel_rewriting_the_amount_fails() fail {
  let d = base()
  let now = t0 + 15 * day
  run(
    d,
    Cancel,
    0,
    tx(
      [stream_input(0, d, d.amount)],
      [continuation(cancelled(d, now, 400_000_000), 500_000_000)],
      now - 600_000,
      now,
      sender_key,
    ),
  )
}

test cancel_before_cliff_closes_and_burns_ref() {
  let d = StreamDatum { ..base(), cliff_time: t0 + 7 * day }
  let now = t0 + 3 * day
  let t = tx(
    [stream_input(0, d, d.amount)],
    [untagged(wallet(sender_key), d.amount)],
    now - 600_000,
    now,
    sender_key,
  )
  run(d, Cancel, 0, burning(t, [ref_name(d.nft)]))
}

test cancel_before_cliff_without_burn_fails() fail {
  let d = StreamDatum { ..base(), cliff_time: t0 + 7 * day }
  let now = t0 + 3 * day
  run(
    d,
    Cancel,
    0,
    tx(
      [stream_input(0, d, d.amount)],
      [untagged(wallet(sender_key), d.amount)],
      now - 600_000,
      now,
      sender_key,
    ),
  )
}

test dao_script_sender_can_cancel() {
  // A script credential authorizes by running as a withdraw-0.
  let dao = #"55555555555555555555555555555555555555555555555555555555"
  let d = StreamDatum { ..base(), sender: Script(dao) }
  let now = t0 + 15 * day
  let t = Transaction {
    ..tx(
      [stream_input(0, d, d.amount)],
      [continuation(cancelled(d, now, 500_000_000), 500_000_000)],
      now - 600_000,
      now,
      recipient_key,
    ),
    withdrawals: [Pair(Script(dao), 0)],
  }
  run(d, Cancel, 0, t)
}

fn stray(d: StreamDatum) -> Input {
  Input {
    output_reference: ref(0),
    output: Output { ..continuation(d, d.amount), value: usdm(d.amount) },
  }
}

test stray_funds_go_back_to_the_sender() {
  // No reference token: not a stream. The sender takes it back.
  let d = base()
  run(
    d,
    Cancel,
    0,
    tx(
      [stray(d)],
      [untagged(wallet(sender_key), d.amount)],
      t0,
      t0 + 1,
      sender_key,
    ),
  )
}

test stray_funds_cannot_be_withdrawn() fail {
  let d = base()
  run(
    d,
    Withdraw,
    0,
    tx(
      [stray(d), holder(recipient_key, d)],
      [],
      t0 + day,
      t0 + day + 1,
      recipient_key,
    ),
  )
}

// ---- pause / resume ----

test pause_freezes_accrual() {
  let d = base()
  let now = t0 + 10 * day
  let paused = StreamDatum { ..d, paused_at: Some(now) }
  and {
    accrued(paused, now + 10 * day) == accrued(d, now),
    run(
      d,
      Pause,
      0,
      tx(
        [stream_input(0, d, d.amount)],
        [continuation(paused, d.amount)],
        now - 600_000,
        now,
        sender_key,
      ),
    ),
  }
}

test pause_by_holder_fails() fail {
  let d = base()
  let now = t0 + 10 * day
  run(
    d,
    Pause,
    0,
    tx(
      [stream_input(0, d, d.amount), holder(recipient_key, d)],
      [continuation(StreamDatum { ..d, paused_at: Some(now) }, d.amount)],
      now - 600_000,
      now,
      recipient_key,
    ),
  )
}

test pause_draining_funds_fails() fail {
  let d = base()
  let now = t0 + 10 * day
  run(
    d,
    Pause,
    0,
    tx(
      [stream_input(0, d, d.amount)],
      [continuation(StreamDatum { ..d, paused_at: Some(now) }, d.amount - 1)],
      now - 600_000,
      now,
      sender_key,
    ),
  )
}

test resume_shifts_schedule_and_keeps_accrued() {
  let p = t0 + 10 * day
  let d = StreamDatum { ..base(), paused_at: Some(p) }
  let now = t0 + 12 * day
  let next = StreamDatum {
    ..d,
    start_time: t0 + 2 * day,
    cliff_time: t0 + 2 * day,
    end_time: t0 + 32 * day,
    paused_at: None,
  }
  and {
    accrued(next, now) == accrued(d, now),
    run(
      d,
      Resume,
      0,
      tx(
        [stream_input(0, d, d.amount)],
        [continuation(next, d.amount)],
        now,
        now + 600_000,
        sender_key,
      ),
    ),
  }
}

test withdraw_while_paused_is_frozen() fail {
  // Paused at day 10 (333.33 accrued); at day 20 the holder can't take 500.
  let d = StreamDatum { ..base(), paused_at: Some(t0 + 10 * day) }
  let now = t0 + 20 * day
  run(
    d,
    Withdraw,
    0,
    tx(
      [stream_input(0, d, d.amount), holder(recipient_key, d)],
      [continuation(d, 500_000_000), tagged(treasury(), 0, 5_000_000)],
      now,
      now + 600_000,
      recipient_key,
    ),
  )
}
