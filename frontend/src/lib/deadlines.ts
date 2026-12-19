import type { Network } from "./networks";

/**
 * How far ahead a transaction that runs a Plutus script may set its validity upper bound. The node turns slots into
 * times only up to its forecast horizon, 3k/f slots past its tip: 36 hours on preprod and mainnet (k = 2160,
 * f = 0.05) and 7.2 hours on preview (k = 432). A bound past it is refused when the transaction is submitted
 * (`TimeTranslationPastHorizon`), however many admins signed. Every team proposal runs the stream script.
 */
export const HORIZON_MS: Record<Network, number> = {
  mainnet: 36 * 3600_000,
  preprod: 36 * 3600_000,
  preview: 7.2 * 3600_000,
};

/**
 * A proposal's deadline: its transaction's validity upper bound, the time the admins have to sign and submit it. Well
 * inside the horizon, since the node measures that from its tip, which may lag a little.
 */
export const DEADLINE_MS: Record<Network, number> = {
  mainnet: 24 * 3600_000,
  preprod: 24 * 3600_000,
  preview: 5 * 3600_000,
};

/** "24 hours", "5 hours". */
export const deadlineText = (network: Network) => `${DEADLINE_MS[network] / 3600_000} hours`;

/** Is this deadline too far ahead for the chain to read it now? Such a transaction can't land until it isn't. */
export const pastHorizon = (validUntil: number, network: Network, now = Date.now()) => validUntil > now + HORIZON_MS[network];
