"use client";

import Link from "next/link";
import { TxRef } from "@/components/ahead/TxRef";
import { amt } from "@/lib/format";
import type { EventKind } from "@/lib/stream";
import { ago, type Activity as Item } from "./dashMath";
import a from "./Activity.module.css";

const KIND: Partial<Record<EventKind, { label: string; color: string; glyph: string }>> = {
  withdraw: { label: "Withdrawn", color: "#c8ebcf", glyph: "↓" },
  pause: { label: "Paused", color: "#ffcadc", glyph: "Ⅱ" },
  resume: { label: "Resumed", color: "#dcebfc", glyph: "▶" },
  cancel: { label: "Cancelled", color: "#eef0ec", glyph: "×" },
};

/**
 * The History tab: what the wallet did to its streams on chain (withdraw, pause, resume, cancel; see historyFeed),
 * newest first, each with how long ago and a link to the explorer.
 */
export function History({ items, now }: { items: Item[]; now: number }) {
  if (items.length === 0) return <p className={a.empty}>No withdrawals, pauses or cancels on your streams yet.</p>;
  return (
    <ol className={a.list}>
      {items.map((e) => {
        const k = KIND[e.kind];
        if (!k) return null;
        const sign = e.kind === "withdraw" ? "+" : e.kind === "cancel" ? "↩ " : "";
        return (
          <li key={e.key} className={a.item}>
            <span className={a.icon} style={{ background: k.color }} aria-hidden="true">
              {k.glyph}
            </span>
            <span className={a.body}>
              <span className={a.what}>
                {k.label}
                {e.amount !== null && e.amount > 0n && (
                  <b>
                    {" "}
                    {sign}
                    {amt(e.amount, "headline")} {e.stream.token}
                  </b>
                )}
              </span>
              <Link href={`/streams/${e.stream.id}`} className={a.stream}>
                {e.stream.name}
              </Link>
            </span>
            <span className={a.when}>
              <time dateTime={new Date(e.time * 1000).toISOString()}>{ago(now - e.time)}</time>
              {e.txHash && <TxRef hash={e.txHash} compact />}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
