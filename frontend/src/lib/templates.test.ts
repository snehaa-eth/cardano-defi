import assert from "node:assert/strict";
import { test } from "node:test";
import { readCreatePrefill, readPayrollPrefill } from "./prefill.ts";
import { TEMPLATES, templateDates, templateHref, templateLength } from "./templates.ts";

const NOW = Date.parse("2026-12-12T10:00:00Z");

test("every template is terms the validator accepts", () => {
  const ids = new Set<string>();
  for (const t of TEMPLATES) {
    assert.ok(!ids.has(t.id), `duplicate id ${t.id}`);
    ids.add(t.id);
    assert.ok(Number(t.amount) > 0, t.id);
    assert.ok(t.days > 0 && Number.isInteger(t.days), t.id);
    // start ≤ cliff < end: the form refuses a cliff that doesn't end before the stream.
    assert.ok(t.cliff >= 0 && t.cliff < t.days, t.id);
    if (t.kind === "create") assert.ok(new TextEncoder().encode(t.title).length <= 60, t.id);
  }
});

test("a template's link pre-fills exactly its terms", () => {
  for (const t of TEMPLATES) {
    const href = templateHref(t, NOW);
    const q = new URLSearchParams(href.split("?")[1] ?? "");
    if (t.kind === "create") {
      assert.ok(href.startsWith("/create?"), t.id);
      const p = readCreatePrefill(q);
      const dates = templateDates(t, NOW);
      assert.deepEqual(
        { token: p.token, amount: p.amount, cliff: p.cliff, start: p.start, end: p.end },
        { token: t.token, amount: t.amount, cliff: t.cliff, start: dates.start, end: dates.end },
        t.id,
      );
    } else {
      assert.ok(href.startsWith("/payroll?"), t.id);
      const p = readPayrollPrefill(q);
      assert.equal(p.token, t.token);
      assert.equal(p.lines?.length, t.lines);
      assert.ok(p.lines?.every((l) => l.recipient === "" && l.amount === t.amount));
    }
  }
});

test("lengths read the way people say them", () => {
  assert.equal(templateLength(30), "30 days");
  assert.equal(templateLength(84), "12 weeks");
  assert.equal(templateLength(14), "2 weeks");
  assert.equal(templateLength(7), "1 week");
  assert.equal(templateLength(365), "1 year");
  assert.equal(templateLength(1461), "4 years");
});

test("templatePerSecond is the contract's per-second rate, rounded down", async () => {
  const { templatePerSecond } = await import("./templates.ts");
  const salary = TEMPLATES.find((t) => t.id === "salary")!;
  // 5000 over 30 days: 5_000_000_000 raw / 2_592_000 s = 1929 raw/s.
  assert.equal(templatePerSecond(salary), 0.001929);
  for (const t of TEMPLATES) assert.ok(templatePerSecond(t) > 0, t.id);
});
