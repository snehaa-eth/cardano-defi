// Writes the docs an AI agent reads, from the SDK's own files:
//
//   frontend/public/llms.txt       what Hyperfluid is and where its docs are (llmstxt.org)
//   frontend/public/llms-full.txt  the agent guide and the whole SDK README, in one file
//
// The output is committed, so the frontend builds without reading off-chain/. Run `just llms` after changing either
// source; `--check` fails when the committed files are out of date.
import { readFileSync, writeFileSync } from "node:fs";

const APP = "https://hyperfluid-app.vercel.app";
const REPO = "https://github.com/snehaa-eth/cardano-defi";
const at = (p) => new URL(`../${p}`, import.meta.url);
const read = (p) => readFileSync(at(p), "utf8").trim();

const guide = read("off-chain/docs/ai-guide.md");
// The README's section for people working on the package itself is noise here.
const readme = read("off-chain/README.md").split("\n## Developing this package")[0].trim();

const index = `# Hyperfluid

> Per-second stablecoin streams on Cardano: payroll, vesting, grants and pay-as-you-go access. The TypeScript SDK, @hyperfluid-cardano/sdk, creates, reads and claims streams in the browser and in Node. Each stream is an NFT, and whoever holds it gets paid.

Pre-release and not audited. Build on Cardano Preview or Preprod, and use Mainnet only with small amounts. Read the full docs before writing code: they hold the rules that keep payments safe.

## Docs

- [Full SDK docs for agents](${APP}/llms-full.txt): rules, examples and the whole API in one file
- [SDK docs](${APP}/docs): the same guide as a web page

## Optional

- [Contract rules](${REPO}/blob/main/spec/stream.md): what the validator enforces
- [Source](${REPO}): contract, SDK and app
- [App](${APP}/dashboard): create and claim streams without code
`;

const files = { "frontend/public/llms.txt": index, "frontend/public/llms-full.txt": `${guide}\n\n---\n\n${readme}\n` };

const check = process.argv.includes("--check");
let stale = false;
for (const [path, text] of Object.entries(files)) {
  let now = null;
  try {
    now = readFileSync(at(path), "utf8");
  } catch {}
  if (now === text) continue;
  if (check) {
    stale = true;
    console.error(`${path} is out of date: run \`just llms\``);
  } else {
    writeFileSync(at(path), text);
    console.log(`Wrote ${path}`);
  }
}
process.exitCode = stale ? 1 : 0;
