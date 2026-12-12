import assert from "node:assert/strict";
import { test } from "node:test";
import { toRaw } from "./format.ts";
import { spanLabel, templateById, TEMPLATES } from "./templates.ts";

test("every template is terms the validator accepts", () => {
  const ids = new Set<string>();
  for (const t of TEMPLATES) {
    assert.ok(!ids.has(t.id), `duplicate id ${t.id}`);
    ids.add(t.id);
    assert.ok(toRaw(t.amount) > 0n, t.id);
    assert.ok(t.days > 0 && Number.isInteger(t.days), t.id);
    // start ≤ cliff < end: the form refuses a cliff that doesn't end before the stream.
    assert.ok(t.cliffDays >= 0 && t.cliffDays < t.days, t.id);
    assert.ok(new TextEncoder().encode(t.name).length <= 60, t.id);
  }
});

test("lengths read the way people say them", () => {
  assert.equal(spanLabel(30), "30 days");
  assert.equal(spanLabel(84), "12 weeks");
  assert.equal(spanLabel(182), "6 months");
  assert.equal(spanLabel(1461), "4 years");
  assert.equal(spanLabel(730), "2 years");
  assert.equal(spanLabel(7), "1 week");
  assert.equal(templateById("vest-4y")?.cliffDays, 365);
  assert.equal(templateById("nope"), null);
});
