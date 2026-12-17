import { type StreamErrorCode, StreamError } from "./errors.js";
import type { CreateBatch } from "./hyperfluid.js";

// Payroll that can be picked up safely. A batch over five people takes several
// transactions, so it can stop half way. The error then says who was paid, who
// wasn't, and which transaction might still land, and `resumeBatch` carries on
// without paying anyone twice.

/** One transaction of a batch. */
export type BatchPart = { txHash: string; streamIds: string[]; recipients: CreateBatch["recipients"] };

/** Where a batch stands. Plain data: store it (amounts as strings) and resume after a reload. */
export type BatchState = {
  spec: CreateBatch;
  /** Submitted, and confirmed except possibly the last one of a finished batch. */
  completed: BatchPart[];
  /** Sent, or maybe sent, without a confirmation. It can't land after `expiresAt` (POSIX ms). */
  uncertain: (BatchPart & { expiresAt: number }) | null;
  /** Not sent. */
  remaining: CreateBatch["recipients"];
};

export class BatchError extends StreamError {
  readonly state: BatchState;

  constructor(code: StreamErrorCode, message: string, state: BatchState, cause?: unknown) {
    super(code, message);
    this.name = "BatchError";
    this.state = state;
    if (cause !== undefined) this.cause = cause;
  }
}

export const isBatchError = (e: unknown): e is BatchError => e instanceof BatchError;
