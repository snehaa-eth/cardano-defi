//// Datum and redeemers of the `stream` validator. See spec/stream.md.

use cardano/address.{Credential}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{OutputReference}

/// One stream: `amount` of (`token_policy`, `token_name`) accruing between
/// `start_time` and `end_time` (POSIX ms), nothing before `cliff_time`. What
/// has been withdrawn is not stored: it is `amount` minus what the UTxO still
/// holds.
///
/// The recipient is whoever holds the stream's NFT: the CIP-68 user token
/// (222) named `nft`, minted by this same script. Transferring that token
/// transfers the stream.
pub type StreamDatum {
  /// Authorizes Cancel, Pause, Resume. A key signs. A script acts through a
  /// spent input of its own (an organisation's native multisig treasury, which
  /// then gets Cancel's remainder back) or through withdraw-0 (a DAO script).
  sender: Credential,
  /// The stream's 28-byte id: blake2b_224 of its seed output reference. The
  /// NFT's names are the CIP-68 labels (100) and (222) followed by this id.
  nft: ByteArray,
  token_policy: PolicyId,
  token_name: AssetName,
  amount: Int,
  start_time: Int,
  cliff_time: Int,
  end_time: Int,
  /// `Some(t)` while paused: accrual is frozen at `t`.
  paused_at: Option<Int>,
  /// `Some(group_id(seed))` when this stream is one share of a split stream:
  /// up to 3 streams minted together with the same token, sender and
  /// schedule. `None` for a single stream or a batch.
  group: Option<ByteArray>,
  /// This stream's share of its group, in basis points (10000 = 100%). 10000
  /// when `group` is `None`.
  share_bps: Int,
}

/// The datum a stream UTxO holds. It has the CIP-68 shape (metadata, version,
/// extra) because the UTxO also holds the NFT's reference token (100), so
/// wallets read the NFT's name and image from `metadata`. The validator never
/// reads `metadata` or `version`; it only requires that they carry over.
pub type StreamState {
  metadata: Data,
  version: Int,
  stream: StreamDatum,
}

pub type StreamRedeemer {
  Withdraw
  Cancel
  Pause
  Resume
  /// The sender gives the stream to a new sender (`to`), and changes nothing
  /// else: the team that replaces a treasury whose admins changed, say.
  /// Last, so the others keep their constructor numbers.
  Handover { to: Credential }
}

pub type NftRedeemer {
  /// Mint `count` stream NFT pairs, ids `nft_id(seed, 0)` .. `count - 1`.
  /// The seed must be spent by the transaction, which makes every id unique.
  MintStreams { seed: OutputReference, count: Int }
  /// Burn only. Reference tokens can only be burned by spending their stream.
  BurnNfts
}
