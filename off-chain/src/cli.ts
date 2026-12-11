import { findValidator, bundledBlueprint, hasBundledBlueprint } from "./contract.js";
import { loadEnv } from "./node.js";

// `npm start` / `just dev`: shows whether the blueprint is bundled and the
// environment is ready to submit stream transactions. Transactions themselves
// run through src/deploy-stream.ts (`just deploy-stream`).

function main(): void {
  if (!hasBundledBlueprint()) {
    console.log("No blueprint bundled.");
    console.log("Build the on-chain component first:  just -f ../on-chain/Justfile build");
    return;
  }
  const stream = findValidator(bundledBlueprint!, "stream.spend");
  console.log("Bundled on-chain blueprint:");
  console.log(`  stream (spend): ${stream.length} hex chars`);
  console.log("");

  const env = loadEnv();
  const missing = env.ok ? [] : [...env.missing];
  if (!(process.env.TREASURY_ADDRESS ?? "").trim()) missing.push("TREASURY_ADDRESS");
  if (missing.length === 0) {
    console.log("Environment ready.");
    console.log("  just deploy-stream    # apply params + on-chain smoke test");
    console.log("  just sweep-streams    # cancel this signer's leftover streams");
  } else {
    console.log("To submit transactions, set the following (see .env.example):");
    for (const key of missing) console.log(`  - ${key}`);
  }
}

main();
