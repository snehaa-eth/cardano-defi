import assert from "node:assert/strict";
import { test } from "node:test";
import { addressProblem, amountProblem, emptyRow, mergeRows, parseRecipientList, toStreamInputs, validateRows, type RecipientRow } from "./batchRecipients.ts";

// Real Preview addresses: a base address, an enterprise one and a script one.
const A = "addr_test1qpeuecd2d0pk4uaw6u2vupa7lu9c8f0qjwpw244xtvlv7j0kc92th8q6s9d3dum97q00westv2p9g753dwpmstrcumksx4qfhl";
const B = "addr_test1vqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqd9tg5t";
const C = "addr_test1wp0gn8zpzgfvavahyjds05cujc89dvxvc4r7t9fgtlpqfuc4rkaul";
const row = (address: string, amount: string): RecipientRow => ({ ...emptyRow(), address, amount });

test("real testnet addresses pass; a one-character typo, mainnet and stake addresses don't", () => {
  for (const a of [A, B, C]) assert.equal(addressProblem(a), null, a);
  const typo = A.slice(0, 40) + (A[40] === "q" ? "p" : "q") + A.slice(41);
  assert.match(addressProblem(typo)!, /character/);
  assert.match(addressProblem("addr1" + A.slice(10))!, /mainnet/);
  assert.match(addressProblem("stake_test1uqqqq")!, /stake address/);
  assert.match(addressProblem("hello")!, /addr_test1/);
});

test("amounts: plain decimals up to 6 places, above zero", () => {
  assert.equal(amountProblem("1000"), null);
  assert.equal(amountProblem("250.5"), null);
  assert.equal(amountProblem("1,000.25"), null);
  assert.match(amountProblem("0")!, /above zero/);
  assert.match(amountProblem("1.1234567")!, /6 decimals/);
  assert.match(amountProblem("ten")!, /plain number/);
  assert.match(amountProblem("")!, /Enter/);
});

test("parses commas, spaces, tabs, either column order, quotes and a header", () => {
  const p = parseRecipientList(`address,amount\n${A}, 1000\n${B}  250.5\n${C}\t500\n"1,200.75","${A}"\n\nnot a row\n${B}`);
  assert.deepEqual(p.rows, [
    { address: A, amount: "1000" },
    { address: B, amount: "250.5" },
    { address: C, amount: "500" },
    { address: A, amount: "1200.75" },
  ]);
  assert.deepEqual(p.skipped.map((s) => [s.line, s.reason]), [[7, "no address"], [8, "no amount"]]);
  // A CSV file's plain "address,amount", amounts of three digits included, and a thousands comma after a comma.
  assert.deepEqual(parseRecipientList(`${C},750\r\n${A},1,000\r\n${B};42`).rows, [
    { address: C, amount: "750" },
    { address: A, amount: "1000" },
    { address: B, amount: "42" },
  ]);
});

test("merge fills blank rows first, skips listed addresses and holds the cap", () => {
  const start = [emptyRow("1000"), row(A, "10")];
  const m = mergeRows(start, [{ address: B, amount: "1" }, { address: A, amount: "2" }, { address: C, amount: "3" }], 3);
  assert.deepEqual(m.rows.map((r) => [r.address, r.amount]), [[B, "1"], [A, "10"], [C, "3"]]);
  assert.equal(m.rows[0]!.id, start[0]!.id);
  assert.deepEqual([m.added, m.duplicates, m.dropped], [2, 1, 0]);
  const full = mergeRows(m.rows, [{ address: "addr_test1x", amount: "1" }], 3);
  assert.deepEqual([full.added, full.dropped], [0, 1]);
});

test("validation is per row and per field, and flags the repeated address", () => {
  const rows = [row(A, "100"), row(A, "0"), row("addr1nope", "5")];
  const e = validateRows(rows, "Preview");
  assert.equal(e[rows[0]!.id], undefined);
  assert.match(e[rows[1]!.id]!.address!, /row 1/);
  assert.match(e[rows[1]!.id]!.amount!, /above zero/);
  assert.match(e[rows[2]!.id]!.address!, /Preview/);
});

test("stream inputs are raw units, exact", () => {
  assert.deepEqual(toStreamInputs([row(A, "1000.5"), row(B, "0.000001")]), [
    { recipient: A, amount: 1_000_500_000n },
    { recipient: B, amount: 1n },
  ]);
  assert.throws(() => toStreamInputs([row(A, "x")]), /Row 1/);
});

test("on mainnet, addr1 addresses pass and testnet ones don't", () => {
  const M = "addr1q9euecd2d0pk4uaw6u2vupa7lu9c8f0qjwpw244xtvlv7j0kc92th8q6s9d3dum97q00westv2p9g753dwpmstrcumks9rafmq";
  assert.equal(addressProblem(M, "Mainnet", true), null);
  assert.match(addressProblem(A, "Mainnet", true)!, /testnet address/);
  assert.match(addressProblem(M, "Preview")!, /mainnet address/);
  const rows = [row(M, "10")];
  assert.deepEqual(validateRows(rows, "Mainnet", true), {});
  assert.equal(toStreamInputs(rows, true)[0]!.amount, 10_000_000n);
});
