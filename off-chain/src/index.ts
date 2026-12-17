// Library entry point: the Hyperfluid stream SDK. Framework-agnostic and
// browser-safe, so it can be imported from a backend or a frontend:
//
//   import { Hyperfluid } from "@hyperfluid-cardano/sdk";
//   const hf = await Hyperfluid.connect({ network: "preview", provider, wallet });
//   await hf.create({ recipient, token: "USDM", amount: "1000", end: { days: 30 } });
//
// StreamContract is the lower-level layer under it, for full control.
//
// React hooks live behind "@hyperfluid-cardano/sdk/react".
//
// Node-only helpers (building a wallet from environment variables) live behind
// the "@hyperfluid-cardano/sdk/node" subpath so they never reach a browser bundle.
export * from "./batch.js";
export * from "./contract.js";
export * from "./deployments.js";
export * from "./errors.js";
export { type StreamEvent, type StreamEventKind, type StreamHistory } from "./history.js";
export * from "./hyperfluid.js";
export * from "./recipients.js";
export * from "./stream.js";
export * from "./tokens.js";
export { type Valuation, type ValuationOptions } from "./valuation.js";
export { type WatchEvent, type WatchEventType, type WatchOptions, type WatchTarget } from "./watch.js";
