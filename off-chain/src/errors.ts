// Errors the SDK raises before a transaction reaches the chain. Each has a
// stable `code`, so an integrator can branch on it instead of on the message.

export type StreamErrorCode =
  /** No blueprint was bundled into this build and no `compiledCode` was given. */
  | "NO_BLUEPRINT"
  /** The bundled validator, with the deployment's parameters, is not the deployed script. */
  | "BLUEPRINT_MISMATCH"
  /** A deployment parameter is unusable (e.g. a script treasury address). */
  | "BAD_PARAMS"
  /** The action needs a signing wallet and none was given. */
  | "NO_WALLET"
  /** The wallet has no UTxO to seed the new streams' NFT ids. */
  | "NO_SEED"
  /** A new stream's fields can't pass the validator (schedule, amount, recipient). */
  | "BAD_STREAM"
  /** Too many or too few streams for one transaction. */
  | "BATCH_SIZE"
  /** The wallet does not hold the stream's NFT, so it can't withdraw. */
  | "NOT_HOLDER"
  /** Nothing has accrued beyond what was already withdrawn. */
  | "NOTHING_ACCRUED"
  /** Pause on a paused stream, or Resume on a running one. */
  | "WRONG_STATE"
  /** A UTxO that is not a stream of this script. */
  | "NOT_A_STREAM"
  /** No live stream has this id (it closed, or never existed). */
  | "STREAM_NOT_FOUND"
  /** A token the registry doesn't list on this network, or ada (not streamable: see tokens.ts). */
  | "TOKEN_NOT_SUPPORTED"
  /** The wallet, or an address to pay, is on another network than the SDK. */
  | "WRONG_NETWORK"
  /** A sender action from a wallet that is not the stream's sender. */
  | "NOT_SENDER"
  /** A script sender's action without the withdraw-0 that authorizes it. */
  | "NEEDS_AUTHORIZATION"
  /** The built transaction would leave the holder less than they have earned: refused before signing. */
  | "UNSAFE_FOR_HOLDER"
  /** A batch stopped part way: a BatchError, whose `state` goes to `resumeBatch`. */
  | "BATCH_INCOMPLETE"
  /** A batch can't go on yet: its last transaction may still land. Try again after `state.uncertain.expiresAt`. */
  | "BATCH_PENDING"
  /** The provider can't list an asset's transactions, so a stream's past can't be read. */
  | "HISTORY_UNAVAILABLE"
  /** An amount or time that can't be read exactly (e.g. too many decimals). */
  | "BAD_AMOUNT";

export class StreamError extends Error {
  readonly code: StreamErrorCode;

  constructor(code: StreamErrorCode, message: string) {
    super(message);
    this.name = "StreamError";
    this.code = code;
  }
}

export const isStreamError = (e: unknown, code?: StreamErrorCode): e is StreamError =>
  e instanceof StreamError && (code === undefined || e.code === code);
