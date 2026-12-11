import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * The stream validator's unapplied code, read from the repo's blueprint/plutus.json (AGENTS.md, Golden rule 1: the
 * blueprint is the on-chain → off-chain contract). The file only exists after an on-chain build (Golden rule 2), so a
 * missing or unreadable blueprint answers 503 and the app says the contract isn't built, instead of crashing.
 */

const BLUEPRINT = path.resolve(process.cwd(), "..", "blueprint", "plutus.json");

export async function GET() {
  try {
    const bp = JSON.parse(await readFile(BLUEPRINT, "utf8")) as { validators?: { title: string; compiledCode?: string }[] };
    const spend = bp.validators?.find((v) => v.title === "stream.spend" || v.title.endsWith(".stream.spend"));
    if (!spend?.compiledCode) return Response.json({ error: "No stream validator in blueprint/plutus.json." }, { status: 503 });
    return Response.json({ stream: spend.compiledCode });
  } catch {
    return Response.json({ error: "blueprint/plutus.json not found: run `just build`." }, { status: 503 });
  }
}
