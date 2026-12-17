import assert from "node:assert/strict";
import { test } from "node:test";
import type { Stream } from "../../lib/stream.ts";
import { checkAnswer, createFacts, fallbackExplain, numbersIn } from "./explainFacts.ts";

const START = Date.parse("2026-12-12T00:00:00Z") / 1000;
const DAY = 86_400;

const stream = (over: Partial<Stream> = {}): Stream => ({
  id: "",
  name: "Test",
  sender: "addr_test1sender",
  recipient: "addr_test1recipient",
  token: "USDM",
  deposit: 5_000_000_000n,
  start: START,
  end: START + 30 * DAY,
  cliff: START,
  withdrawn: 0n,
  pausedAt: null,
  cancelledAt: null,
  nft: { policyId: "", assetName: "", burned: false },
  batch: null,
  group: null,
  shareBps: 10_000,
  events: [],
  ...over,
});

test("the facts come from the stream maths", () => {
  const f = createFacts(stream());
  assert.equal(f.amount, "5,000.00");
  assert.equal(f.days, "30");
  assert.equal(f.perDay, "166.66");
  assert.equal(f.perSecond, "0.001929");
  assert.equal(f.feeOnFull, "50.00");
  assert.equal(f.recipientNet, "4,950.00");
  assert.deepEqual(
    f.cancel.map((c) => [c.at, c.recipientKeeps, c.senderGetsBack]),
    [
      ["25%", "1,250.00", "3,750.00"],
      ["50%", "2,500.00", "2,500.00"],
    ],
  );
});

test("a cancel inside the cliff leaves the recipient nothing", () => {
  const f = createFacts(stream({ cliff: START + 10 * DAY }));
  assert.equal(f.cliffDays, "10");
  assert.equal(f.cancel[0]!.inCliff, true);
  assert.equal(f.cancel[0]!.recipientKeeps, "0.00");
  assert.equal(f.cancel[0]!.senderGetsBack, "5,000.00");
  assert.equal(f.cancel[1]!.recipientKeeps, "2,500.00");
});

test("numbersIn reads grouped and decimal numbers", () => {
  assert.deepEqual(numbersIn("lock 5,000.00 USDM, 25% in, 0.001929 a second"), [5000, 25, 0.001929]);
});

test("an answer may only use the facts' numbers", () => {
  const f = createFacts(stream());
  assert.equal(checkAnswer("You lock 5,000.00 USDM over 30 days; the fee is 1%, so they get 4,950.00 USDM.", f), null);
  assert.match(checkAnswer("You lock 5,000.00 USDM; they get about 4,900 after fees.", f) ?? "", /4900/);
  assert.equal(checkAnswer("", f), "empty");
});

test("the fallback passes its own check", () => {
  for (const s of [stream(), stream({ cliff: START + 7 * DAY }), stream({ recipient: "addr_test1sender" })]) {
    const f = createFacts(s);
    assert.equal(checkAnswer(fallbackExplain(f), f), null);
  }
});
