//// Accrual maths and output checks for the `stream` validator. The curve is
//// contracts-library's `vesting/linear.vested_quantity`; this module adds the
//// cliff, pause and the 1% fee around it. Mirrors frontend/src/lib/stream.ts.

use aiken/collection/list
use aiken/crypto
use aiken/interval.{Finite, Interval}
use aiken/primitive/bytearray
use cardano/address.{Address, Credential, Script, VerificationKey}
use cardano/assets.{Assets, PolicyId}
use cardano/transaction.{Datum, InlineDatum, Input, Output, OutputReference}
use contracts_library/vesting/linear
use stream/types.{StreamDatum}

/// CIP-67 label (100): the reference token, held by the stream UTxO.
pub const ref_label = #"000643b0"

/// CIP-67 label (222): the user token, held by the recipient.
pub const user_label = #"000de140"

/// The id of the `i`-th stream minted with `seed`: blake2b_224 of the bytes
/// [i, seed index, seed tx id]. Fails for `i` or an index above 255 (a byte),
/// so every id has exactly one (seed, i).
pub fn nft_id(seed: OutputReference, i: Int) -> ByteArray {
  crypto.blake2b_224(
    bytearray.push(bytearray.push(seed.transaction_id, seed.output_index), i),
  )
}

/// A split stream's group id: blake2b_224 of [seed index, seed tx id], the
/// nft_id preimage without the stream byte, so it is never a stream's id.
pub fn group_id(seed: OutputReference) -> ByteArray {
  crypto.blake2b_224(bytearray.push(seed.transaction_id, seed.output_index))
}

pub fn ref_name(id: ByteArray) -> ByteArray {
  bytearray.concat(ref_label, id)
}

pub fn user_name(id: ByteArray) -> ByteArray {
  bytearray.concat(user_label, id)
}

/// Some input of the transaction holds the token: its owner authorized the tx.
pub fn holds(inputs: List<Input>, policy: PolicyId, name: ByteArray) -> Bool {
  list.any(
    inputs,
    fn(i) { assets.quantity_of(i.output.value, policy, name) > 0 },
  )
}

/// Accrued to the recipient by `now`, in base units: 0 before the cliff, then
/// linear from `start_time`, frozen at `paused_at` while paused. Never more
/// than `amount`.
pub fn accrued(d: StreamDatum, now: Int) -> Int {
  let t = when d.paused_at is {
    Some(p) ->
      if p < now {
        p
      } else {
        now
      }
    None -> now
  }
  if t < d.cliff_time {
    0
  } else {
    linear.vested_quantity(d.amount, d.start_time, d.end_time, t)
  }
}

/// The protocol fee on a payout, floored: `fee_bps = 100` is 1%.
pub fn fee_on(payout: Int, fee_bps: Int) -> Int {
  payout * fee_bps / 10000
}

/// The datum is untrusted: a schedule the maths assumes.
pub fn schedule_ok(d: StreamDatum) -> Bool {
  and {
    d.amount > 0,
    d.start_time < d.end_time,
    d.start_time <= d.cliff_time,
    d.cliff_time <= d.end_time,
  }
}

/// Quantity of the streamed asset in a value.
pub fn locked(d: StreamDatum, value: Assets) -> Int {
  assets.quantity_of(value, d.token_policy, d.token_name)
}

/// The earliest moment the transaction can land.
pub fn lower_time(range: Interval) -> Int {
  expect Finite(t) = range.lower_bound.bound_type
  t
}

/// The latest moment the transaction can land.
pub fn upper_time(range: Interval) -> Int {
  expect Finite(t) = range.upper_bound.bound_type
  t
}

/// Streamed asset paid to `address` by outputs tagged with the inline datum
/// `own_ref`. The tag ties a payout to one stream, so two streams settled in
/// one transaction can't both count the same output.
pub fn paid_to(
  outputs: List<Output>,
  address: Address,
  own_ref: OutputReference,
  d: StreamDatum,
) -> Int {
  let tag: Data = own_ref
  list.foldl(
    outputs,
    0,
    fn(o, acc) {
      if o.address == address && o.datum == InlineDatum(tag) {
        acc + locked(d, o.value)
      } else {
        acc
      }
    },
  )
}

/// Streamed asset paid to any address whose payment credential is `cred`, by
/// outputs tagged with the inline datum `own_ref` (as in `paid_to`). The stake
/// part is free: a treasury can receive at any of its addresses.
pub fn refunded(
  outputs: List<Output>,
  cred: Credential,
  own_ref: OutputReference,
  d: StreamDatum,
) -> Int {
  let tag: Data = own_ref
  list.foldl(
    outputs,
    0,
    fn(o, acc) {
      if o.address.payment_credential == cred && o.datum == InlineDatum(tag) {
        acc + locked(d, o.value)
      } else {
        acc
      }
    },
  )
}

/// Does the transaction spend an input held by the script sender `cred`? For
/// a native multisig treasury this is how it acts: spending its input makes
/// the ledger run the native script, so M of its N keys signed. The stream
/// script itself never counts: its own inputs are spent by every action.
pub fn spends_from(
  inputs: List<Input>,
  cred: Credential,
  own_policy: PolicyId,
) -> Bool {
  when cred is {
    Script(hash) ->
      hash != own_policy && list.any(
        inputs,
        fn(i) { i.output.address.payment_credential == cred },
      )
    VerificationKey(_) -> False
  }
}

/// Only ada, the streamed asset and exactly one of the stream's own reference
/// token, no reference script: nothing can be pushed onto a stream's UTxO.
pub fn is_clean(o: Output, d: StreamDatum, nft_policy: PolicyId) -> Bool {
  let ref_nft = ref_name(d.nft)
  and {
    o.reference_script == None,
    assets.quantity_of(o.value, nft_policy, ref_nft) == 1,
    list.all(
      assets.flatten(o.value),
      fn(entry) {
        let (policy, name, _) = entry
        or {
          policy == assets.ada_policy_id,
          policy == d.token_policy && name == d.token_name,
          policy == nft_policy && name == ref_nft,
        }
      },
    ),
  }
}

/// The stream continues: outputs at the spent input's full address carrying
/// `next` (the datum after this action), each clean (so each carries the
/// stream's reference token) and each holding at least `required` of the asset. There must be at least `k` of them, `k` counting
/// the inputs that share the spent input's datum or already carry `next`.
/// Composed from contracts-library's anti-merge rule (vesting/linear): one
/// output can never stand in for two streams.
pub fn continues(
  own: Output,
  inputs: List<Input>,
  outputs: List<Output>,
  next: Datum,
  d: StreamDatum,
  required: Int,
  nft_policy: PolicyId,
) -> Bool {
  let k = list.count(
    inputs,
    fn(i) {
      i.output.address == own.address && (
        i.output.datum == own.datum || i.output.datum == next
      )
    },
  )
  let continuations = list.filter(
    outputs,
    fn(o) { o.address == own.address && o.datum == next },
  )
  list.length(continuations) >= k && list.all(
    continuations,
    fn(o) { is_clean(o, d, nft_policy) && locked(d, o.value) >= required },
  )
}
