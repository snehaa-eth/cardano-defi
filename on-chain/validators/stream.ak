use aiken/collection/dict
use aiken/collection/list
use aiken/interval
use aiken/math
use cardano/address.{Address, Script, VerificationKey}
use cardano/assets.{PolicyId}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction, find_input,
  placeholder,
}
use contracts_library/authorization
use stream/helpers.{
  accrued, continues, fee_on, group_id, holds, is_clean, locked, lower_time,
  nft_id, paid_to, ref_name, refunded, schedule_ok, spends_from, upper_time,
  user_name,
}
use stream/types.{
  BurnNfts, Cancel, Handover, MintStreams, NftRedeemer, Pause, Resume,
  StreamDatum, StreamRedeemer, StreamState, Withdraw,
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
    // A script sender acts through a spent input of its own (a native
    // multisig treasury) or through withdraw-0 (a DAO's Plutus script).
    let by_treasury = fn() { spends_from(inputs, d.sender, policy) }
    let sender_ok = fn() {
      or {
        authorization.is_authorized(d.sender, extra_signatories, withdrawals),
        by_treasury(),
      }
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
        // `now` never passes the point where accrual already stopped (the end,
        // or the pause): a later end would make earned funds look unearned,
        // and a second Cancel could take them back.
        Cancel -> {
          expect sender_ok()
          let latest = math.min(upper_time(validity_range), d.end_time)
          let now = when d.paused_at is {
            Some(p) -> math.min(latest, p)
            None -> latest
          }
          let vested = accrued(d, now)
          let owed = vested - withdrawn
          // A treasury sender gets the unearned part back at its own
          // credential, tagged to this stream: the admins can't route it to
          // one of themselves, and one output can't count for two streams.
          let unearned = in_qty - math.max(owed, 0)
          and {
            unearned <= 0 || !by_treasury() || refunded(
              outputs,
              d.sender,
              own_ref,
              d,
            ) >= unearned,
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
            },
          }
        }
        // Freeze accrual at the latest the tx can land. No funds move.
        Pause -> {
          expect sender_ok()
          expect None = d.paused_at
          // Capped at the end, like Cancel: a pause can't land after accrual
          // has already stopped.
          let now = math.min(upper_time(validity_range), d.end_time)
          carry(StreamDatum { ..d, paused_at: Some(now) }, in_qty)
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
        // The sender hands the stream to a new sender. Only the sender
        // changes: the deposit, the schedule, the pause and the holder stay,
        // so what the holder earned and will earn is untouched. Never to the
        // stream script itself, which could then never act as its sender.
        Handover { to } -> and {
            sender_ok(),
            to != Script(policy),
            carry(StreamDatum { ..d, sender: to }, in_qty),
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
          group_ok(
            list.map(ids, fn(id) { funded_stream(self.outputs, policy, id) }),
            seed,
          ),
        }
      }
    }
  }

  else(_) {
    fail
  }
}

/// The datum of the output at this script that holds the reference token of
/// stream `id`, under a datum for that stream with a sound schedule, not
/// paused, holding exactly its amount and nothing else. Fails if there is none.
fn funded_stream(
  outputs: List<Output>,
  policy: PolicyId,
  id: ByteArray,
) -> StreamDatum {
  expect Some(o) = list.find(
    outputs,
    fn(o) {
      and {
        o.address.payment_credential == Script(policy),
        assets.quantity_of(o.value, policy, ref_name(id)) == 1,
      }
    },
  )
  expect InlineDatum(raw) = o.datum
  expect state: StreamState = raw
  let d = state.stream
  expect and {
      d.nft == id,
      schedule_ok(d),
      d.paused_at == None,
      locked(d, o.value) == d.amount,
      is_clean(o, d, policy),
    }
  d
}

/// The streams minted together, in id order, form either independent streams
/// (a batch: every `group` is `None`, every share 10000) or one split stream:
/// 1 to 3 streams under `group_id(seed)` with the same sender, token and
/// schedule, shares above 0 summing to 10000, and amounts that follow the
/// rounding rule: each stream after the first gets
/// `floor(total × share_bps / 10000)`, and the first gets the rest, so the
/// amounts add up to the total exactly.
fn group_ok(streams: List<StreamDatum>, seed: OutputReference) -> Bool {
  expect [first, ..rest] = streams
  when first.group is {
    None -> list.all(streams, fn(d) { d.group == None && d.share_bps == 10000 })
    Some(g) -> {
      let total = list.foldl(streams, 0, fn(d, acc) { acc + d.amount })
      and {
        g == group_id(seed),
        list.length(streams) <= 3,
        list.foldl(streams, 0, fn(d, acc) { acc + d.share_bps }) == 10000,
        list.all(
          streams,
          fn(d) {
            and {
              d.group == first.group,
              d.share_bps > 0,
              d.sender == first.sender,
              d.token_policy == first.token_policy,
              d.token_name == first.token_name,
              d.start_time == first.start_time,
              d.cliff_time == first.cliff_time,
              d.end_time == first.end_time,
            }
          },
        ),
        list.all(rest, fn(d) { d.amount == total * d.share_bps / 10000 }),
      }
    }
  }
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
    group: None,
    share_bps: 10000,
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

// ---- more withdraw: fees, bounds, continuations (invariants 2, 3, 4, 5) ----

/// The usual withdraw at day 15: 500 kept, fee 5, signed by the holder.
fn withdraw_at_day_15(d: StreamDatum, outputs: List<Output>) -> Transaction {
  let now = t0 + 15 * day
  tx(
    [stream_input(0, d, d.amount), holder(recipient_key, d)],
    outputs,
    now,
    now + 600_000,
    recipient_key,
  )
}

test withdraw_at_day_15_baseline() {
  // The unchanged transaction passes, so each failing case below fails only
  // because of the one thing it changes.
  let d = base()
  run(
    d,
    Withdraw,
    0,
    withdraw_at_day_15(
      d,
      [continuation(d, 500_000_000), tagged(treasury(), 0, 5_000_000)],
    ),
  )
}

test withdraw_fee_to_wrong_address_fails() fail {
  // The fee goes to the holder's own wallet, tagged, instead of the treasury.
  let d = base()
  run(
    d,
    Withdraw,
    0,
    withdraw_at_day_15(
      d,
      [
        continuation(d, 500_000_000),
        tagged(wallet(recipient_key), 0, 5_000_000),
      ],
    ),
  )
}

test withdraw_untagged_fee_fails() fail {
  // Right amount, right address, but no tag: it can't be tied to this stream.
  let d = base()
  run(
    d,
    Withdraw,
    0,
    withdraw_at_day_15(
      d,
      [continuation(d, 500_000_000), untagged(treasury(), 5_000_000)],
    ),
  )
}

test withdraw_fee_tagged_for_another_stream_fails() fail {
  let d = base()
  run(
    d,
    Withdraw,
    0,
    withdraw_at_day_15(
      d,
      [continuation(d, 500_000_000), tagged(treasury(), 1, 5_000_000)],
    ),
  )
}

test withdraw_without_lower_bound_fails() fail {
  // No validity start: `now` is unknown, so nothing can be claimed.
  let d = base()
  let t = Transaction {
    ..withdraw_at_day_15(
      d,
      [continuation(d, 500_000_000), tagged(treasury(), 0, 5_000_000)],
    ),
    validity_range: interval.before(t0 + 15 * day + 600_000),
  }
  run(d, Withdraw, 0, t)
}

test withdraw_rewriting_the_datum_fails() fail {
  // The continuation moves the end out a day: not the same stream any more.
  let d = base()
  let moved = StreamDatum { ..d, end_time: d.end_time + day }
  run(
    d,
    Withdraw,
    0,
    withdraw_at_day_15(
      d,
      [continuation(moved, 500_000_000), tagged(treasury(), 0, 5_000_000)],
    ),
  )
}

test withdraw_continuation_to_other_stake_address_fails() fail {
  // Same script, but the continuation adds a stake key: a different full address.
  let d = base()
  let staked = Output {
    ..continuation(d, 500_000_000),
    address: script_address() |> address.with_delegation_key(sender_key),
  }
  run(
    d,
    Withdraw,
    0,
    withdraw_at_day_15(d, [staked, tagged(treasury(), 0, 5_000_000)]),
  )
}

test withdraw_continuation_with_reference_script_fails() fail {
  let d = base()
  let with_script = Output {
    ..continuation(d, 500_000_000),
    reference_script: Some(
      #"88888888888888888888888888888888888888888888888888888888",
    ),
  }
  run(
    d,
    Withdraw,
    0,
    withdraw_at_day_15(d, [with_script, tagged(treasury(), 0, 5_000_000)]),
  )
}

test withdraw_with_another_streams_nft_fails() fail {
  // The signer holds the NFT of stream 1, not of this stream.
  let d = base()
  let other = StreamDatum { ..base(), nft: nft_id(seed(0), 1) }
  let now = t0 + 15 * day
  run(
    d,
    Withdraw,
    0,
    tx(
      [stream_input(0, d, d.amount), holder(recipient_key, other)],
      [continuation(d, 500_000_000), tagged(treasury(), 0, 5_000_000)],
      now,
      now + 600_000,
      recipient_key,
    ),
  )
}

test withdraw_nothing_new_fails() fail {
  // 500 already taken at day 15; a second claim at day 15 has nothing to pay.
  let d = base()
  let now = t0 + 15 * day
  run(
    d,
    Withdraw,
    0,
    tx(
      [stream_input(0, d, 500_000_000), holder(recipient_key, d)],
      [continuation(d, 500_000_000)],
      now,
      now + 600_000,
      recipient_key,
    ),
  )
}

test withdraw_exactly_at_cliff() {
  // The cliff opens at day 7: the 7 days accrued so far are all claimable.
  let d = StreamDatum { ..base(), cliff_time: t0 + 7 * day }
  let now = t0 + 7 * day
  run(
    d,
    Withdraw,
    0,
    tx(
      [stream_input(0, d, d.amount), holder(recipient_key, d)],
      [continuation(d, 766_666_667), tagged(treasury(), 0, 2_333_333)],
      now,
      now + 600_000,
      recipient_key,
    ),
  )
}

test withdraw_dust_needs_no_fee_output() {
  // A claim under 100 base units floors the 1% fee to zero: no treasury output.
  let d = base()
  let now = t0 + 25
  let claim = accrued(d, now)
  and {
    claim > 0,
    fee_on(claim, fee_bps) == 0,
    run(
      d,
      Withdraw,
      0,
      tx(
        [stream_input(0, d, d.amount), holder(recipient_key, d)],
        [continuation(d, d.amount - claim)],
        now,
        now + 600_000,
        recipient_key,
      ),
    ),
  }
}

test fee_is_floored() {
  and {
    fee_on(5_000_000_000, fee_bps) == 50_000_000,
    fee_on(199, fee_bps) == 1,
    fee_on(99, fee_bps) == 0,
  }
}

test two_identical_streams_one_continuation_fails() fail {
  // Two inputs under the same datum can't be settled into one output
  // (contracts-library anti-merge: k inputs need k continuations).
  let d = base()
  let now = t0 + 15 * day
  run(
    d,
    Withdraw,
    0,
    tx(
      [
        stream_input(0, d, d.amount),
        stream_input(1, d, d.amount),
        holder(recipient_key, d),
      ],
      [continuation(d, 500_000_000), tagged(treasury(), 0, 5_000_000)],
      now,
      now + 600_000,
      recipient_key,
    ),
  )
}

// ---- more cancel (invariant 2) ----

test cancel_without_upper_bound_fails() fail {
  // No validity end: the sender could claim to cancel at any time.
  let d = base()
  let now = t0 + 15 * day
  let t = Transaction {
    ..tx(
      [stream_input(0, d, d.amount)],
      [continuation(cancelled(d, now, 500_000_000), 500_000_000)],
      now - 600_000,
      now,
      sender_key,
    ),
    validity_range: interval.after(now - 600_000),
  }
  run(d, Cancel, 0, t)
}

test cancel_after_partial_withdraw_keeps_only_whats_owed() {
  // 500 withdrawn; at day 21, 700 has accrued, so 200 is owed and stays
  // locked. The sender takes the other 300.
  let d = base()
  let now = t0 + 21 * day
  run(
    d,
    Cancel,
    0,
    tx(
      [stream_input(0, d, 500_000_000)],
      [
        continuation(cancelled(d, now, 700_000_000), 200_000_000),
        untagged(wallet(sender_key), 300_000_000),
      ],
      now - 600_000,
      now,
      sender_key,
    ),
  )
}

test cancel_paused_stream_freezes_at_the_pause() {
  // Paused at day 10, cancelled at day 20: only the 10 days before the pause
  // are owed, and the schedule ends at the pause, so they are fully vested.
  let d = StreamDatum { ..base(), paused_at: Some(t0 + 10 * day) }
  let now = t0 + 20 * day
  let vested = accrued(d, now)
  and {
    vested == accrued(base(), t0 + 10 * day),
    run(
      d,
      Cancel,
      0,
      tx(
        [stream_input(0, d, d.amount)],
        [
          continuation(cancelled(d, t0 + 10 * day, vested), vested),
          untagged(wallet(sender_key), d.amount - vested),
        ],
        now - 600_000,
        now,
        sender_key,
      ),
    ),
  }
}

test cancel_after_end_leaves_everything_to_the_holder() {
  // Fully accrued: cancel takes nothing back and the end doesn't move.
  let d = base()
  let now = t0 + 31 * day
  run(
    d,
    Cancel,
    0,
    tx(
      [stream_input(0, d, d.amount)],
      [continuation(cancelled(d, d.end_time, d.amount), d.amount)],
      now - 600_000,
      now,
      sender_key,
    ),
  )
}

/// About how far ahead the ledger accepts an upper validity bound: 36 hours.
const horizon = 129_600_000

/// The sender cancels at `real` with the latest upper bound the ledger takes,
/// leaving a schedule that ends at `end`. Everything vested stays locked.
fn cancel_far_ahead(d: StreamDatum, real: Int, end: Int) -> Bool {
  let vested = accrued(d, real)
  run(
    d,
    Cancel,
    0,
    tx(
      [stream_input(0, d, d.amount)],
      [
        continuation(cancelled(d, end, vested), vested),
        untagged(wallet(sender_key), d.amount - vested),
      ],
      real - 600_000,
      real + horizon,
      sender_key,
    ),
  )
}

// Clawback: a Cancel that moves the end past the point where accrual stopped
// makes earned funds look unearned. The sender then pauses with a tight bound
// and cancels again to take the difference. The first Cancel must be refused.

test cancel_stretching_an_ended_stream_fails() fail {
  // 30 days, all 1,000 earned. The second cancel would take about 47.
  let d = base()
  cancel_far_ahead(d, d.end_time, d.end_time + horizon)
}

test cancel_stretching_an_ended_one_day_stream_fails() fail {
  // Worst on short streams: the second cancel would take about 600 of 1,000.
  let d = StreamDatum { ..base(), end_time: t0 + day }
  cancel_far_ahead(d, d.end_time, d.end_time + horizon)
}

test cancel_stretching_a_paused_stream_fails() fail {
  // Paused at day 10 of 30: accrual stopped there, well before `end_time`.
  let p = t0 + 10 * day
  let d = StreamDatum { ..base(), paused_at: Some(p) }
  cancel_far_ahead(d, p, p + horizon)
}

test cancel_far_ahead_keeps_earned_withdrawable() {
  // The same far bound is fine when the end stays where accrual stopped, and
  // the holder can then take everything owed at once.
  let p = t0 + 10 * day
  let ended = base()
  let paused = StreamDatum { ..base(), paused_at: Some(p) }
  let left = cancelled(paused, p, accrued(paused, p))
  and {
    cancel_far_ahead(ended, ended.end_time, ended.end_time),
    cancel_far_ahead(paused, p, p),
    run(
      left,
      Withdraw,
      0,
      tx(
        [stream_input(0, left, left.amount), holder(recipient_key, left)],
        [tagged(treasury(), 0, fee_on(left.amount, fee_bps))],
        p,
        p + 600_000,
        recipient_key,
      )
        |> burning([ref_name(left.nft), user_name(left.nft)]),
    ),
  }
}

test stray_funds_by_non_sender_fails() fail {
  let d = base()
  run(
    d,
    Cancel,
    0,
    tx(
      [stray(d)],
      [untagged(wallet(recipient_key), d.amount)],
      t0,
      t0 + 1,
      recipient_key,
    ),
  )
}

test stray_funds_cannot_be_paused() fail {
  let d = base()
  run(
    d,
    Pause,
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

// ---- more pause / resume (invariant 7) ----

test pause_twice_fails() fail {
  let p = t0 + 10 * day
  let d = StreamDatum { ..base(), paused_at: Some(p) }
  let now = t0 + 12 * day
  run(
    d,
    Pause,
    0,
    tx(
      [stream_input(0, d, d.amount)],
      [continuation(StreamDatum { ..d, paused_at: Some(now) }, d.amount)],
      now - 600_000,
      now,
      sender_key,
    ),
  )
}

test pause_rewriting_the_schedule_fails() fail {
  // A pause may only set `paused_at`; here it also moves the end out.
  let d = base()
  let now = t0 + 10 * day
  let next = StreamDatum {
    ..d,
    paused_at: Some(now),
    end_time: d.end_time + day,
  }
  run(
    d,
    Pause,
    0,
    tx(
      [stream_input(0, d, d.amount)],
      [continuation(next, d.amount)],
      now - 600_000,
      now,
      sender_key,
    ),
  )
}

test pause_changing_the_nft_metadata_fails() fail {
  // The CIP-68 metadata must carry over unchanged.
  let d = base()
  let now = t0 + 10 * day
  let next = StreamDatum { ..d, paused_at: Some(now) }
  let other: Data = "Renamed stream"
  let blank: Data = [Pair("name", other)]
  let renamed = Output {
    ..continuation(next, d.amount),
    datum: InlineDatum(
      StreamState { metadata: blank, version: 1, stream: next },
    ),
  }
  run(
    d,
    Pause,
    0,
    tx(
      [stream_input(0, d, d.amount)],
      [renamed],
      now - 600_000,
      now,
      sender_key,
    ),
  )
}

test resume_when_not_paused_fails() fail {
  let d = base()
  let now = t0 + 12 * day
  run(
    d,
    Resume,
    0,
    tx(
      [stream_input(0, d, d.amount)],
      [continuation(d, d.amount)],
      now,
      now + 600_000,
      sender_key,
    ),
  )
}

test resume_by_holder_fails() fail {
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
  run(
    d,
    Resume,
    0,
    tx(
      [stream_input(0, d, d.amount), holder(recipient_key, d)],
      [continuation(next, d.amount)],
      now,
      now + 600_000,
      recipient_key,
    ),
  )
}

test resume_with_the_wrong_shift_fails() fail {
  // Paused two days, but the schedule moves out only one: the holder would be
  // credited a day that never streamed.
  let p = t0 + 10 * day
  let d = StreamDatum { ..base(), paused_at: Some(p) }
  let now = t0 + 12 * day
  let next = StreamDatum {
    ..d,
    start_time: t0 + day,
    cliff_time: t0 + day,
    end_time: t0 + 31 * day,
    paused_at: None,
  }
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
  )
}

// ---- more mint (invariant 6) ----

test mint_paused_stream_fails() fail {
  let d = StreamDatum { ..base(), paused_at: Some(t0) }
  run_mint(one(), mint_tx(1, [continuation(d, d.amount)], 1))
}

test mint_zero_amount_fails() fail {
  let d = StreamDatum { ..base(), amount: 0 }
  run_mint(one(), mint_tx(1, [continuation(d, 0)], 1))
}

test mint_cliff_before_start_fails() fail {
  let d = StreamDatum { ..base(), cliff_time: t0 - 1 }
  run_mint(one(), mint_tx(1, [continuation(d, d.amount)], 1))
}

test mint_junk_on_stream_output_fails() fail {
  let d = base()
  let junk = Output {
    ..continuation(d, d.amount),
    value: stream_value(d, d.amount)
      |> assets.add(
          #"77777777777777777777777777777777777777777777777777777777",
          "JUNK",
          1,
        ),
  }
  run_mint(one(), mint_tx(1, [junk], 1))
}

test mint_datum_for_another_id_fails() fail {
  // The output holds stream 0's reference token under stream 1's datum.
  let d0 = base()
  let d1 = StreamDatum { ..base(), nft: nft_id(seed(0), 1) }
  let mislabelled = Output {
    ..continuation(d1, d1.amount),
    value: stream_value(d0, d0.amount),
  }
  run_mint(one(), mint_tx(1, [mislabelled], 1))
}

test mint_without_inline_datum_fails() fail {
  let d = base()
  let bare = Output { ..continuation(d, d.amount), datum: NoDatum }
  run_mint(one(), mint_tx(1, [bare], 1))
}

test burn_mixed_with_a_mint_fails() fail {
  // BurnNfts may only burn: one burn can't cover a fresh user token.
  let t = Transaction {
    ..placeholder,
    mint: assets.from_asset(script_hash, user_name(base().nft), -1)
      |> assets.add(script_hash, user_name(nft_id(seed(0), 1)), 1),
  }
  run_mint(BurnNfts, t)
}

// ---- split streams (groups) ----

/// Member `i` of a split of seed(0): `amount`, `share` bps.
fn member(i: Int, amount: Int, share: Int) -> StreamDatum {
  StreamDatum {
    ..base(),
    nft: nft_id(seed(0), i),
    amount,
    group: Some(group_id(seed(0))),
    share_bps: share,
  }
}

fn mint_group(members: List<StreamDatum>) -> Bool {
  let count = list.length(members)
  run_mint(
    MintStreams { seed: seed(0), count },
    mint_tx(count, list.map(members, fn(d) { continuation(d, d.amount) }), 1),
  )
}

test group_id_matches_offchain() {
  // Same vector in off-chain/src/split.test.ts.
  group_id(seed(0)) == #"8378d3f4927fd88909309dd1079b4ce68f64592a10dd523705d13f1c"
}

test group_id_is_not_a_stream_id() {
  group_id(seed(0)) != nft_id(seed(0), 0)
}

test split_two_ways() {
  mint_group([member(0, 600_000_000, 6000), member(1, 400_000_000, 4000)])
}

test split_three_ways_remainder_to_first() {
  // 1,000.000001 USDM split 50/30/20: the floors leave 1 unit over, and it
  // goes to the first recipient; the amounts add up to the total.
  mint_group(
    [
      member(0, 500_000_001, 5000),
      member(1, 300_000_000, 3000),
      member(2, 200_000_000, 2000),
    ],
  )
}

test split_remainder_to_last_fails() fail {
  mint_group(
    [
      member(0, 500_000_000, 5000),
      member(1, 300_000_000, 3000),
      member(2, 200_000_001, 2000),
    ],
  )
}

test split_of_one_is_whole() {
  mint_group([member(0, 1_000_000_000, 10000)])
}

test split_shares_9999_fails() fail {
  mint_group([member(0, 600_000_000, 6000), member(1, 400_000_000, 3999)])
}

test split_shares_10001_fails() fail {
  mint_group([member(0, 600_000_000, 6001), member(1, 400_000_000, 4000)])
}

test split_zero_share_fails() fail {
  mint_group([member(0, 1_000_000_000, 10000), member(1, 1, 0)])
}

test split_four_ways_fails() fail {
  mint_group(
    [
      member(0, 250_000_000, 2500),
      member(1, 250_000_000, 2500),
      member(2, 250_000_000, 2500),
      member(3, 250_000_000, 2500),
    ],
  )
}

test split_amounts_off_the_shares_fails() fail {
  // 70/30 by amount, 60/40 by share.
  mint_group([member(0, 700_000_000, 6000), member(1, 300_000_000, 4000)])
}

test split_different_end_fails() fail {
  mint_group(
    [
      member(0, 600_000_000, 6000),
      StreamDatum { ..member(1, 400_000_000, 4000), end_time: t0 + 60 * day },
    ],
  )
}

test split_different_token_fails() fail {
  let other = #"88888888888888888888888888888888888888888888888888888888"
  let m1 = StreamDatum { ..member(1, 400_000_000, 4000), token_policy: other }
  let t = mint_tx(
    2,
    [
      continuation(member(0, 600_000_000, 6000), 600_000_000),
      Output {
        ..continuation(m1, 0),
        value: assets.from_lovelace(2_000_000)
          |> assets.add(other, usdm_name, 400_000_000)
          |> assets.add(script_hash, ref_name(m1.nft), 1),
      },
    ],
    1,
  )
  run_mint(MintStreams { seed: seed(0), count: 2 }, t)
}

test split_different_sender_fails() fail {
  mint_group(
    [
      member(0, 600_000_000, 6000),
      StreamDatum {
        ..member(1, 400_000_000, 4000),
        sender: VerificationKey(buyer_key),
      },
    ],
  )
}

test split_wrong_group_id_fails() fail {
  mint_group(
    [
      member(0, 600_000_000, 6000),
      StreamDatum { ..member(1, 400_000_000, 4000), group: Some(#"00") },
    ],
  )
}

test split_mixed_with_a_single_stream_fails() fail {
  mint_group(
    [
      member(0, 600_000_000, 10000),
      StreamDatum { ..member(1, 400_000_000, 10000), group: None },
    ],
  )
}

test batch_with_a_partial_share_fails() fail {
  mint_group(
    [
      StreamDatum { ..member(0, 600_000_000, 6000), group: None },
      StreamDatum { ..member(1, 400_000_000, 4000), group: None },
    ],
  )
}

/// A two-way 50/50 split of 1,000 USDM, both members cancelled at day 15 in
/// one transaction, each continuation keeping the 250 its holder earned.
fn group_cancel(outputs: List<Output>, signer: ByteArray) -> Transaction {
  let now = t0 + 15 * day
  tx(
    [
      stream_input(0, member(0, 500_000_000, 5000), 500_000_000),
      stream_input(1, member(1, 500_000_000, 5000), 500_000_000),
    ],
    outputs,
    now - 600_000,
    now,
    signer,
  )
}

fn group_cancel_outputs() -> List<Output> {
  let now = t0 + 15 * day
  [
    continuation(
      cancelled(member(0, 500_000_000, 5000), now, 250_000_000),
      250_000_000,
    ),
    continuation(
      cancelled(member(1, 500_000_000, 5000), now, 250_000_000),
      250_000_000,
    ),
    untagged(wallet(sender_key), 500_000_000),
  ]
}

test cancel_whole_group_in_one_tx() {
  let t = group_cancel(group_cancel_outputs(), sender_key)
  and {
    run(member(0, 500_000_000, 5000), Cancel, 0, t),
    run(member(1, 500_000_000, 5000), Cancel, 1, t),
  }
}

test cancel_group_dropping_one_continuation_fails() fail {
  // Member 1's continuation is missing: its 250 went to the sender.
  let now = t0 + 15 * day
  let t = group_cancel(
    [
      continuation(
        cancelled(member(0, 500_000_000, 5000), now, 250_000_000),
        250_000_000,
      ),
      untagged(wallet(sender_key), 750_000_000),
    ],
    sender_key,
  )
  run(member(1, 500_000_000, 5000), Cancel, 1, t)
}

test cancel_group_by_non_sender_fails() fail {
  let t = group_cancel(group_cancel_outputs(), recipient_key)
  run(member(0, 500_000_000, 5000), Cancel, 0, t)
}

test script_sender_cancels_group() {
  let dao = #"55555555555555555555555555555555555555555555555555555555"
  let m = fn(i) {
    StreamDatum { ..member(i, 500_000_000, 5000), sender: Script(dao) }
  }
  let now = t0 + 15 * day
  let t = Transaction {
    ..tx(
      [stream_input(0, m(0), 500_000_000), stream_input(1, m(1), 500_000_000)],
      [
        continuation(cancelled(m(0), now, 250_000_000), 250_000_000),
        continuation(cancelled(m(1), now, 250_000_000), 250_000_000),
      ],
      now - 600_000,
      now,
      recipient_key,
    ),
    withdrawals: [Pair(Script(dao), 0)],
  }
  run(m(0), Cancel, 0, t) && run(m(1), Cancel, 1, t)
}

test pause_whole_group_in_one_tx() {
  let now = t0 + 10 * day
  let m0 = member(0, 500_000_000, 5000)
  let m1 = member(1, 500_000_000, 5000)
  let t = tx(
    [stream_input(0, m0, 500_000_000), stream_input(1, m1, 500_000_000)],
    [
      continuation(StreamDatum { ..m0, paused_at: Some(now) }, 500_000_000),
      continuation(StreamDatum { ..m1, paused_at: Some(now) }, 500_000_000),
    ],
    now - 600_000,
    now,
    sender_key,
  )
  run(m0, Pause, 0, t) && run(m1, Pause, 1, t)
}

// ---- pause cap, and Cancel -> Pause -> Cancel ----

test pause_after_end_is_capped_at_the_end() {
  let d = base()
  let now = t0 + 31 * day
  run(
    d,
    Pause,
    0,
    tx(
      [stream_input(0, d, d.amount)],
      [continuation(StreamDatum { ..d, paused_at: Some(d.end_time) }, d.amount)],
      now - 600_000,
      now + 30 * day,
      sender_key,
    ),
  )
}

test pause_after_end_at_the_upper_bound_fails() fail {
  let d = base()
  let now = t0 + 31 * day
  run(
    d,
    Pause,
    0,
    tx(
      [stream_input(0, d, d.amount)],
      [
        continuation(
          StreamDatum { ..d, paused_at: Some(now + 30 * day) },
          d.amount,
        ),
      ],
      now - 600_000,
      now + 30 * day,
      sender_key,
    ),
  )
}

test cancel_pause_cancel_takes_nothing_earned() {
  // The judges' sequence on an ended stream, nothing withdrawn, each step with
  // an upper bound 30 days out. Every step leaves the holder all 1,000.
  let d = base()
  let far = t0 + 61 * day
  let c1 = cancelled(d, d.end_time, 1_000_000_000)
  let p = StreamDatum { ..c1, paused_at: Some(c1.end_time) }
  let c2 = cancelled(p, c1.end_time, 1_000_000_000)
  and {
    run(
      d,
      Cancel,
      0,
      tx(
        [stream_input(0, d, d.amount)],
        [continuation(c1, d.amount)],
        t0 + 31 * day,
        far,
        sender_key,
      ),
    ),
    run(
      c1,
      Pause,
      0,
      tx(
        [stream_input(0, c1, d.amount)],
        [continuation(p, d.amount)],
        t0 + 32 * day,
        far,
        sender_key,
      ),
    ),
    run(
      p,
      Cancel,
      0,
      tx(
        [stream_input(0, p, d.amount)],
        [continuation(c2, d.amount)],
        t0 + 33 * day,
        far,
        sender_key,
      ),
    ),
    accrued(c2, t0 + 33 * day) == 1_000_000_000,
  }
}

test cancel_pause_cancel_clawing_back_fails() fail {
  // The last cancel tries to keep only half for the holder.
  let d = base()
  let far = t0 + 61 * day
  let c1 = cancelled(d, d.end_time, 1_000_000_000)
  let p = StreamDatum { ..c1, paused_at: Some(c1.end_time) }
  run(
    p,
    Cancel,
    0,
    tx(
      [stream_input(0, p, d.amount)],
      [
        continuation(cancelled(p, t0 + 15 * day, 500_000_000), 500_000_000),
        untagged(wallet(sender_key), 500_000_000),
      ],
      t0 + 33 * day,
      far,
      sender_key,
    ),
  )
}

test cancel_mid_stream_then_again_keeps_real_earnings() {
  // Cancel at day 1 with an upper bound at day 29: the holder's curve is the
  // original one up to day 29. A second cancel at day 2 leaves them exactly
  // what the original stream had earned by day 2.
  let d = base()
  let c1 = cancelled(d, t0 + 29 * day, accrued(d, t0 + 29 * day))
  let day2 = t0 + 2 * day
  let c2 = cancelled(c1, day2, accrued(c1, day2))
  and {
    accrued(c1, day2) == accrued(d, day2),
    run(
      c1,
      Cancel,
      0,
      tx(
        [stream_input(0, c1, c1.amount)],
        [
          continuation(c2, c2.amount),
          untagged(wallet(sender_key), c1.amount - c2.amount),
        ],
        day2 - 600_000,
        day2,
        sender_key,
      ),
    ),
  }
}

// ---- organisation treasuries: a native multisig as the sender ----
// The treasury acts by spending one of its own inputs: the ledger then runs
// its native script (M of N admin keys). On Cancel the unearned part goes back
// to the treasury's credential, tagged to the stream. Nothing here signs as
// the sender: `recipient_key` signs, so only the treasury input authorizes.

const org_hash = #"77777777777777777777777777777777777777777777777777777777"

fn org_address() -> Address {
  address.from_script(org_hash)
}

fn org_input(hash: ByteArray) -> Input {
  Input {
    output_reference: ref(7),
    output: Output {
      address: address.from_script(hash),
      value: assets.from_lovelace(10_000_000),
      datum: NoDatum,
      reference_script: None,
    },
  }
}

fn org(d: StreamDatum) -> StreamDatum {
  StreamDatum { ..d, sender: Script(org_hash) }
}

/// The org cancels `base()` at day 15: 500 stays for the holder, `refund`
/// is the output meant to take the other 500 back.
fn org_cancel(spent: List<Input>, refund: Output) -> Transaction {
  let d = org(base())
  let now = t0 + 15 * day
  tx(
    [stream_input(0, d, d.amount), ..spent],
    [continuation(cancelled(d, now, 500_000_000), 500_000_000), refund],
    now - 600_000,
    now,
    recipient_key,
  )
}

test org_cancels_with_a_treasury_input() {
  run(
    org(base()),
    Cancel,
    0,
    org_cancel([org_input(org_hash)], tagged(org_address(), 0, 500_000_000)),
  )
}

test org_cancel_without_a_treasury_input_fails() fail {
  run(
    org(base()),
    Cancel,
    0,
    org_cancel([], tagged(org_address(), 0, 500_000_000)),
  )
}

test org_cancel_with_another_scripts_input_fails() fail {
  let other = #"88888888888888888888888888888888888888888888888888888888"
  run(
    org(base()),
    Cancel,
    0,
    org_cancel([org_input(other)], tagged(org_address(), 0, 500_000_000)),
  )
}

test org_cancel_refund_to_an_admin_fails() fail {
  run(
    org(base()),
    Cancel,
    0,
    org_cancel(
      [org_input(org_hash)],
      tagged(wallet(sender_key), 0, 500_000_000),
    ),
  )
}

test org_cancel_untagged_refund_fails() fail {
  run(
    org(base()),
    Cancel,
    0,
    org_cancel([org_input(org_hash)], untagged(org_address(), 500_000_000)),
  )
}

test org_cancel_short_refund_fails() fail {
  run(
    org(base()),
    Cancel,
    0,
    org_cancel([org_input(org_hash)], tagged(org_address(), 0, 499_999_999)),
  )
}

test org_refund_may_land_at_any_stake_address_of_the_treasury() {
  let staked = Address {
    ..org_address(),
    stake_credential: Some(address.Inline(VerificationKey(treasury_key))),
  }
  run(
    org(base()),
    Cancel,
    0,
    org_cancel([org_input(org_hash)], tagged(staked, 0, 500_000_000)),
  )
}

test org_cancel_keeping_less_for_the_holder_fails() fail {
  // The holder earned 500; the org tries to take 1 of it back.
  let d = org(base())
  let now = t0 + 15 * day
  run(
    d,
    Cancel,
    0,
    tx(
      [stream_input(0, d, d.amount), org_input(org_hash)],
      [
        continuation(cancelled(d, now, 500_000_000), 499_999_999),
        tagged(org_address(), 0, 500_000_001),
      ],
      now - 600_000,
      now,
      recipient_key,
    ),
  )
}

test org_cancel_before_the_cliff_closes_and_refunds_all() {
  let d = org(StreamDatum { ..base(), cliff_time: t0 + 7 * day })
  let now = t0 + 3 * day
  let t = tx(
    [stream_input(0, d, d.amount), org_input(org_hash)],
    [tagged(org_address(), 0, d.amount)],
    now - 600_000,
    now,
    recipient_key,
  )
  run(d, Cancel, 0, burning(t, [ref_name(d.nft)]))
}

test org_closing_cancel_without_refund_fails() fail {
  let d = org(StreamDatum { ..base(), cliff_time: t0 + 7 * day })
  let now = t0 + 3 * day
  let t = tx(
    [stream_input(0, d, d.amount), org_input(org_hash)],
    [untagged(wallet(sender_key), d.amount)],
    now - 600_000,
    now,
    recipient_key,
  )
  run(d, Cancel, 0, burning(t, [ref_name(d.nft)]))
}

test org_pauses_with_a_treasury_input() {
  let d = org(base())
  let now = t0 + 10 * day
  run(
    d,
    Pause,
    0,
    tx(
      [stream_input(0, d, d.amount), org_input(org_hash)],
      [continuation(StreamDatum { ..d, paused_at: Some(now) }, d.amount)],
      now - 600_000,
      now,
      recipient_key,
    ),
  )
}

test org_pause_without_a_treasury_input_fails() fail {
  let d = org(base())
  let now = t0 + 10 * day
  run(
    d,
    Pause,
    0,
    tx(
      [stream_input(0, d, d.amount)],
      [continuation(StreamDatum { ..d, paused_at: Some(now) }, d.amount)],
      now - 600_000,
      now,
      recipient_key,
    ),
  )
}

test org_resumes_with_a_treasury_input() {
  let p = t0 + 10 * day
  let d = org(StreamDatum { ..base(), paused_at: Some(p) })
  let now = t0 + 12 * day
  let shift = now - p
  run(
    d,
    Resume,
    0,
    tx(
      [stream_input(0, d, d.amount), org_input(org_hash)],
      [
        continuation(
          StreamDatum {
            ..d,
            start_time: d.start_time + shift,
            cliff_time: d.cliff_time + shift,
            end_time: d.end_time + shift,
            paused_at: None,
          },
          d.amount,
        ),
      ],
      now,
      now + 600_000,
      recipient_key,
    ),
  )
}

test the_stream_script_is_never_a_treasury() fail {
  // A datum naming the stream script itself as sender: its own input must not
  // count, or anyone could pause any such stream.
  let d = StreamDatum { ..base(), sender: Script(script_hash) }
  let now = t0 + 10 * day
  run(
    d,
    Pause,
    0,
    tx(
      [stream_input(0, d, d.amount)],
      [continuation(StreamDatum { ..d, paused_at: Some(now) }, d.amount)],
      now - 600_000,
      now,
      recipient_key,
    ),
  )
}

/// The org's two-way 50/50 split (as `group_cancel`), cancelled at day 15.
fn org_group_cancel(outputs: List<Output>) -> Transaction {
  let now = t0 + 15 * day
  tx(
    [
      stream_input(0, org(member(0, 500_000_000, 5000)), 500_000_000),
      stream_input(1, org(member(1, 500_000_000, 5000)), 500_000_000),
      org_input(org_hash),
    ],
    outputs,
    now - 600_000,
    now,
    recipient_key,
  )
}

fn org_group_kept() -> List<Output> {
  let now = t0 + 15 * day
  [
    continuation(
      cancelled(org(member(0, 500_000_000, 5000)), now, 250_000_000),
      250_000_000,
    ),
    continuation(
      cancelled(org(member(1, 500_000_000, 5000)), now, 250_000_000),
      250_000_000,
    ),
  ]
}

test org_cancels_whole_group_in_one_tx() {
  let t = org_group_cancel(
    list.concat(
      org_group_kept(),
      [
        tagged(org_address(), 0, 250_000_000),
        tagged(org_address(), 1, 250_000_000),
      ],
    ),
  )
  and {
    run(org(member(0, 500_000_000, 5000)), Cancel, 0, t),
    run(org(member(1, 500_000_000, 5000)), Cancel, 1, t),
  }
}

test org_group_one_refund_counted_for_two_streams_fails() fail {
  // Member 1's 250 went to an admin; member 0's refund can't stand in for it.
  let t = org_group_cancel(
    list.concat(
      org_group_kept(),
      [
        tagged(org_address(), 0, 250_000_000),
        untagged(wallet(sender_key), 250_000_000),
      ],
    ),
  )
  run(org(member(1, 500_000_000, 5000)), Cancel, 1, t)
}

test org_group_dropping_one_continuation_fails() fail {
  let now = t0 + 15 * day
  let t = org_group_cancel(
    [
      continuation(
        cancelled(org(member(0, 500_000_000, 5000)), now, 250_000_000),
        250_000_000,
      ),
      tagged(org_address(), 0, 250_000_000),
      tagged(org_address(), 1, 500_000_000),
    ],
  )
  run(org(member(1, 500_000_000, 5000)), Cancel, 1, t)
}

test org_as_holder_withdraws_through_its_treasury() {
  // The org holds the stream NFT: spending the treasury UTxO that holds it
  // (M of N signatures) is the holder's authorization, as for any wallet.
  let d = base()
  let now = t0 + 15 * day
  let nft_at_org = Input {
    output_reference: ref(9),
    output: Output {
      address: org_address(),
      value: assets.from_lovelace(2_000_000)
        |> assets.add(script_hash, user_name(d.nft), 1),
      datum: NoDatum,
      reference_script: None,
    },
  }
  run(
    d,
    Withdraw,
    0,
    tx(
      [stream_input(0, d, d.amount), nft_at_org],
      [continuation(d, 500_000_000), tagged(treasury(), 0, 5_000_000)],
      now,
      now + 600_000,
      recipient_key,
    ),
  )
}

test key_sender_ignores_a_treasury_input() fail {
  // A key sender is still a signature: spending some script's input instead
  // authorizes nothing.
  let d = base()
  let now = t0 + 10 * day
  run(
    d,
    Pause,
    0,
    tx(
      [stream_input(0, d, d.amount), org_input(org_hash)],
      [continuation(StreamDatum { ..d, paused_at: Some(now) }, d.amount)],
      now - 600_000,
      now,
      recipient_key,
    ),
  )
}

// ---- handing a stream to a new sender ----
// A team whose admins change gets a new treasury (the script is the address).
// Handover lets the old treasury give its running streams to the new one in
// the same transaction, so the new admins can pause and cancel them.

const new_org_hash = #"88888888888888888888888888888888888888888888888888888888"

fn handover_tx(
  d: StreamDatum,
  next: StreamDatum,
  qty: Int,
  spent: List<Input>,
  signer: ByteArray,
) -> Transaction {
  let now = t0 + 10 * day
  tx(
    [stream_input(0, d, d.amount), ..spent],
    [continuation(next, qty)],
    now - 600_000,
    now,
    signer,
  )
}

test org_hands_a_stream_to_its_new_treasury() {
  let d = org(base())
  let to = Script(new_org_hash)
  run(
    d,
    Handover { to },
    0,
    handover_tx(
      d,
      StreamDatum { ..d, sender: to },
      d.amount,
      [org_input(org_hash)],
      recipient_key,
    ),
  )
}

test key_sender_hands_over_with_its_signature() {
  let d = base()
  let to = Script(new_org_hash)
  run(
    d,
    Handover { to },
    0,
    handover_tx(d, StreamDatum { ..d, sender: to }, d.amount, [], sender_key),
  )
}

test handover_keeps_a_pause() {
  let d = org(StreamDatum { ..base(), paused_at: Some(t0 + 5 * day) })
  let to = Script(new_org_hash)
  run(
    d,
    Handover { to },
    0,
    handover_tx(
      d,
      StreamDatum { ..d, sender: to },
      d.amount,
      [org_input(org_hash)],
      recipient_key,
    ),
  )
}

test handover_without_the_sender_fails() fail {
  let d = org(base())
  let to = Script(new_org_hash)
  run(
    d,
    Handover { to },
    0,
    handover_tx(d, StreamDatum { ..d, sender: to }, d.amount, [], recipient_key),
  )
}

test handover_by_another_treasury_fails() fail {
  let d = org(base())
  let to = Script(new_org_hash)
  run(
    d,
    Handover { to },
    0,
    handover_tx(
      d,
      StreamDatum { ..d, sender: to },
      d.amount,
      [org_input(new_org_hash)],
      recipient_key,
    ),
  )
}

test handover_taking_funds_fails() fail {
  let d = org(base())
  let to = Script(new_org_hash)
  run(
    d,
    Handover { to },
    0,
    handover_tx(
      d,
      StreamDatum { ..d, sender: to },
      d.amount - 1,
      [org_input(org_hash)],
      recipient_key,
    ),
  )
}

test handover_changing_the_schedule_fails() fail {
  let d = org(base())
  let to = Script(new_org_hash)
  run(
    d,
    Handover { to },
    0,
    handover_tx(
      d,
      StreamDatum { ..d, sender: to, end_time: d.end_time + day },
      d.amount,
      [org_input(org_hash)],
      recipient_key,
    ),
  )
}

test handover_to_another_sender_than_named_fails() fail {
  let d = org(base())
  run(
    d,
    Handover { to: Script(new_org_hash) },
    0,
    handover_tx(
      d,
      StreamDatum { ..d, sender: VerificationKey(recipient_key) },
      d.amount,
      [org_input(org_hash)],
      recipient_key,
    ),
  )
}

test handover_to_the_stream_script_fails() fail {
  let d = org(base())
  let to = Script(script_hash)
  run(
    d,
    Handover { to },
    0,
    handover_tx(
      d,
      StreamDatum { ..d, sender: to },
      d.amount,
      [org_input(org_hash)],
      recipient_key,
    ),
  )
}

test new_treasury_pauses_after_handover() {
  let d = StreamDatum { ..base(), sender: Script(new_org_hash) }
  let now = t0 + 10 * day
  run(
    d,
    Pause,
    0,
    tx(
      [stream_input(0, d, d.amount), org_input(new_org_hash)],
      [continuation(StreamDatum { ..d, paused_at: Some(now) }, d.amount)],
      now - 600_000,
      now,
      recipient_key,
    ),
  )
}

test old_treasury_cant_pause_after_handover() fail {
  let d = StreamDatum { ..base(), sender: Script(new_org_hash) }
  let now = t0 + 10 * day
  run(
    d,
    Pause,
    0,
    tx(
      [stream_input(0, d, d.amount), org_input(org_hash)],
      [continuation(StreamDatum { ..d, paused_at: Some(now) }, d.amount)],
      now - 600_000,
      now,
      recipient_key,
    ),
  )
}
