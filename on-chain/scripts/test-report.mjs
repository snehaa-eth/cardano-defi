#!/usr/bin/env node
// Runs `aiken check` and writes TEST_REPORT.md: every validator test, grouped by the `// ---- section ----` headings in
// validators/stream.ak, with what it checks (its leading comment, or its name), whether the transaction must be
// accepted or rejected, the result, and its execution cost against the per-transaction limits.
//
// Usage (from on-chain/): node scripts/test-report.mjs [output path, default TEST_REPORT.md]
// Exits non-zero when any test fails, after writing the report.

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = process.argv[2] ?? join(root, "TEST_REPORT.md");

// Per-transaction execution limits (Conway protocol parameters, mainnet and the testnets).
const MAX_TX_MEM = 14_000_000;
const MAX_TX_CPU = 10_000_000_000;

// `aiken check` prints JSON on stdout and exits 1 when a test fails; keep its output either way.
let raw;
try {
  raw = execFileSync("aiken", ["check"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
} catch (e) {
  if (!e.stdout) throw e;
  raw = e.stdout;
}
const result = JSON.parse(raw.replace(/\x1b\[[0-9;]*m/g, "").slice(raw.indexOf("{")));

// Section, expectation and description of each test, from the source.
const meta = new Map();
const sources = ["validators/stream.ak"];
for (const file of sources) {
  const lines = readFileSync(join(root, file), "utf8").split("\n");
  let section = "General";
  let invariants = null;
  lines.forEach((line, i) => {
    // "more withdraw: fees, bounds (invariants 2, 4)" is filed under "withdraw", with its invariants.
    const h = line.match(/^\/\/ ---- (.+?) ----\s*$/);
    if (h) {
      invariants = h[1].match(/\(invariants? ([^)]*)\)/)?.[1] ?? null;
      section = h[1].replace(/\s*\(invariants? [^)]*\)/, "").replace(/^more /, "").replace(/:.*$/, "").trim();
    }
    const t = line.match(/^test (\w+)\(\)\s*(fail)?\s*\{/);
    if (!t) return;
    const notes = [];
    for (let j = i + 1; j < lines.length && /^\s*\/\//.test(lines[j]); j++) notes.push(lines[j].replace(/^\s*\/\/\s?/, ""));
    meta.set(t[1], { section, expectsFailure: Boolean(t[2]), note: notes.join(" "), invariants, file, line: i + 1 });
  });
}

const sentence = (name) => {
  const s = name.replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1) + ".";
};
const pct = (v, max) => `${((v / max) * 100).toFixed(2)}%`;
const num = (v) => v.toLocaleString("en-US");
const cell = (s) => s.replace(/\|/g, "\\|");

const tests = result.modules.flatMap((m) =>
  m.tests.map((t) => {
    const info = meta.get(t.title) ?? { section: m.name, expectsFailure: t.on_failure === "succeed_eventually", note: "", invariants: null, file: "", line: 0 };
    return { module: m.name, ...t, ...info };
  }),
);

const title = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const sections = [...new Set(tests.map((t) => t.section))];
const { total, passed, failed } = result.summary;
const accepted = tests.filter((t) => !t.expectsFailure).length;
const rejected = tests.length - accepted;
const runs = tests.filter((t) => !t.expectsFailure && t.execution_units);
const peak = runs.reduce((a, t) => (t.execution_units.cpu > (a?.execution_units.cpu ?? -1) ? t : a), null);
const peakMem = runs.reduce((a, t) => (t.execution_units.mem > (a?.execution_units.mem ?? -1) ? t : a), null);
let version = "";
try {
  version = execFileSync("aiken", ["--version"], { encoding: "utf8" }).trim();
} catch {}

const md = [];
md.push("# Stream validator: test report", "");
md.push(`Generated ${new Date().toISOString().replace("T", " ").slice(0, 16)} UTC by \`node scripts/test-report.mjs\` with ${version || "aiken"}.`);
md.push("Validator: [`validators/stream.ak`](validators/stream.ak). Spec: [`spec/stream.md`](../spec/stream.md).", "");
md.push(failed === 0 ? `**${passed} of ${total} tests pass.**` : `**${failed} of ${total} tests FAIL.**`, "");
md.push("| | Count |", "|---|---|");
md.push(`| Tests | ${total} |`);
md.push(`| Passed | ${passed} |`);
md.push(`| Failed | ${failed} |`);
md.push(`| Cases that must succeed (valid transactions, correct maths) | ${accepted} |`);
md.push(`| Attacks and mistakes that must be rejected | ${rejected} |`, "");
md.push("A test marked **must reject** passes when the validator refuses the transaction. Cost is the execution budget the test used;");
md.push(`for an accepted transaction that is close to what the script costs on chain. Limits per transaction: ${num(MAX_TX_MEM)} memory, ${num(MAX_TX_CPU)} CPU.`, "");
if (peak) {
  md.push(`Most expensive accepted case: \`${peak.title}\`, ${pct(peak.execution_units.cpu, MAX_TX_CPU)} of the CPU limit;`);
  md.push(`most memory: \`${peakMem.title}\`, ${pct(peakMem.execution_units.mem, MAX_TX_MEM)} of the memory limit.`, "");
}

md.push("## By area", "", "| Area | Tests | Must accept | Must reject | Passed |", "|---|---|---|---|---|");
for (const s of sections) {
  const ts = tests.filter((t) => t.section === s);
  md.push(`| ${title(s)} | ${ts.length} | ${ts.filter((t) => !t.expectsFailure).length} | ${ts.filter((t) => t.expectsFailure).length} | ${ts.filter((t) => t.status === "pass").length} / ${ts.length} |`);
}
md.push("");

for (const s of sections) {
  md.push(`## ${title(s)}`, "");
  const inv = [...new Set(tests.filter((t) => t.section === s && t.invariants).flatMap((t) => t.invariants.split(/,\s*/)))].sort();
  if (inv.length) md.push(`Covers spec invariant${inv.length > 1 ? "s" : ""} ${inv.join(", ")} (see [spec/stream.md](../spec/stream.md#invariants)).`, "");
  md.push("| | Test | What it checks | Expect | CPU | Memory |", "|---|---|---|---|---|---|");
  for (const t of tests.filter((x) => x.section === s)) {
    const ok = t.status === "pass" ? "✅" : "❌";
    const u = t.execution_units;
    const link = t.file ? `[\`${t.title}\`](${t.file}#L${t.line})` : `\`${t.title}\``;
    md.push(
      `| ${ok} | ${link} | ${cell(t.note || sentence(t.title))} | ${t.expectsFailure ? "must reject" : "must accept"} | ${u ? pct(u.cpu, MAX_TX_CPU) : "·"} | ${u ? pct(u.mem, MAX_TX_MEM) : "·"} |`,
    );
  }
  md.push("");
}

const bad = tests.filter((t) => t.status !== "pass");
if (bad.length) {
  md.push("## Failures", "");
  for (const t of bad) {
    md.push(`### \`${t.title}\``, "", "```", ...(t.traces ?? ["(no traces)"]), "```", "");
  }
}

md.push("## Reproduce", "", "```sh", "cd on-chain", "aiken check                      # run every test", "aiken check -m cancel           # only tests whose name matches", "node scripts/test-report.mjs     # regenerate this report", "```", "");

writeFileSync(out, md.join("\n"));
console.log(`${passed}/${total} passed · report written to ${out}`);
process.exit(failed === 0 ? 0 : 1);
