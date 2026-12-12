"use client";

// THROWAWAY preview of PriceCard fixtures. Delete before finishing.
import { useState } from "react";
import { PriceCard, type PriceView } from "@/components/streams/PriceCard";
import { toRaw } from "@/lib/format";
import { applyCancel, applyPause, type Stream } from "@/lib/stream";

const D = 86_400;

function mk(over: Partial<Stream>): Stream {
  return {
    id: "99ba3507b45b9e455c6c61fad16858906717ab793a5cfb446a2b04a8",
    name: "fixture",
    sender: "addr_test1sender",
    recipient: "addr_test1recipient",
    token: "USDM",
    deposit: toRaw("100"),
    start: 0,
    end: 0,
    cliff: 0,
    withdrawn: 0n,
    pausedAt: null,
    cancelledAt: null,
    nft: { policyId: "p", assetName: "a", burned: false },
    batch: null,
    events: [],
    ...over,
  } as Stream;
}

export default function Page() {
  const [t0] = useState(() => Math.floor(Date.now() / 1000));
  const two = mk({ start: t0 - 0.0442 * D, cliff: t0 - 0.0442 * D, end: t0 + 1.9558 * D });
  const year = mk({ deposit: toRaw("12000"), start: t0 - 10 * D, cliff: t0 + 20 * D, end: t0 + 355 * D });
  const paused = applyPause(mk({ start: t0 - 3 * D, cliff: t0 - 3 * D, end: t0 + 7 * D, deposit: toRaw("500") }), t0 - D, "tx");
  const cancelled = applyCancel(mk({ start: t0 - 2 * D, cliff: t0 - 2 * D, end: t0 + 8 * D, deposit: toRaw("1000") }), t0 - D / 2, "tx");
  const sched = mk({ deposit: toRaw("1000"), start: t0 + 3 * D, cliff: t0 + 3 * D, end: t0 + 33 * D });
  const cases: [string, Stream, PriceView][] = [
    ["2-day holder", two, "holder"],
    ["1-year cliff sender", year, "sender"],
    ["paused viewer", paused, "viewer"],
    ["cancelled holder", cancelled, "holder"],
    ["scheduled holder", sched, "holder"],
  ];
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 24, padding: 24, alignItems: "flex-start" }}>
      {cases.map(([name, s, view]) => (
        <div key={name} data-case={name} style={{ width: "min(360px, 100%)" }}>
          <div style={{ fontSize: 12, marginBottom: 6, color: "#888" }}>{name}</div>
          <PriceCard stream={s} view={view} />
        </div>
      ))}
    </div>
  );
}
