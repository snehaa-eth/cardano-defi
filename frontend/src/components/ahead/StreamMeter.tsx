import { amt, withUnit } from "@/lib/format";
import { CELLS, filledCells } from "@/lib/stream";
import s from "./Ticket.module.css";

export type MeterMode = "draft" | "cliff" | "streaming" | "paused" | "done" | "cancelled";

interface Props {
  deposit: bigint;
  streamed: bigint;
  token: string;
  mode: MeterMode;
  /** One slim row of 20 cells (10 under 960px) and no ruler: the same meter, sized for a list row (the dashboard's lanes). */
  compact?: boolean;
}

/**
 * The stream meter: the deposit as 40 cells in 4 groups of 10 (20 in 2 under 960px). Cell n is streamed when
 * streamed >= deposit × (n + 1) / cells. The four ledger states, read for a stream:
 *   lime     streamed to the recipient (earned; withdrawable or already withdrawn)
 *   dither   accrued but still behind the cliff
 *   dashed   not streamed yet
 *   hatch    frozen: paused, or refunded to the sender on cancel
 */
export function StreamMeter(p: Props) {
  const label = `${withUnit(amt(p.streamed, "headline"), p.token)} of ${withUnit(amt(p.deposit, "headline"), p.token)} streamed`;
  if (p.compact) {
    return (
      <div role="meter" aria-valuemin={0} aria-valuemax={Number(p.deposit)} aria-valuenow={Number(p.streamed)} aria-valuetext={label}>
        <Cells {...p} cells={20} groups={4} className={`${s.compact} ${s.wide}`} ruler={false} />
        <Cells {...p} cells={10} groups={2} className={`${s.compact} ${s.narrow}`} ruler={false} />
      </div>
    );
  }
  return (
    <div role="meter" aria-valuemin={0} aria-valuemax={Number(p.deposit)} aria-valuenow={Number(p.streamed)} aria-valuetext={label}>
      <Cells {...p} cells={CELLS} groups={4} className={s.wide} />
      <Cells {...p} cells={20} groups={2} className={s.narrow} />
    </div>
  );
}

function Cells(p: Props & { cells: number; groups: number; className: string; ruler?: boolean }) {
  const shown = p.mode === "draft" ? 0 : p.mode === "done" ? p.cells : filledCells(p.streamed, p.deposit, p.cells);
  const per = p.cells / p.groups;
  const live = p.mode === "streaming" || p.mode === "cliff";
  const caretAt = live && shown > 0 && shown < p.cells ? shown - 1 : -1;
  // While streaming, the next cell fills in step with the money: its share of one cell, 0 to 1.
  const filling =
    p.mode === "streaming" && shown < p.cells && p.deposit > 0n
      ? Number(((p.streamed * BigInt(p.cells) - p.deposit * BigInt(shown)) * 1000n) / p.deposit) / 1000
      : 0;

  const cell = (n: number) => {
    const done = n < shown;
    const cls = [
      s.cell,
      done && p.mode !== "cliff" && s.cellRepaid,
      done && p.mode === "cliff" && s.cellPending,
      !done && (p.mode === "paused" || p.mode === "cancelled") && s.cellBlocked,
      n === caretAt && s.caret,
      n === shown && filling > 0 && s.cellFilling,
    ]
      .filter(Boolean)
      .join(" ");
    const style = n === shown && filling > 0 ? ({ "--fill": `${Math.min(1, filling) * 100}%` } as React.CSSProperties) : undefined;
    return <div key={n} className={cls} style={style} />;
  };

  const marks = p.groups === 4 ? ["0", "25%", "50%", "75%"] : ["0", "50%"];
  return (
    <div className={p.className}>
      <div className={`${s.meter} ${p.groups === 2 ? s.twoCols : ""}`}>
        {Array.from({ length: p.groups }, (_, g) => (
          <div key={g} className={s.group}>
            {Array.from({ length: per }, (_, i) => cell(g * per + i))}
          </div>
        ))}
      </div>
      {p.ruler !== false && (
      <div className={`${s.ruler} ${p.groups === 2 ? s.twoCols : ""}`} aria-hidden="true">
        {marks.map((m, i) => (
          <div key={m} className={`${s.tick} ${i === marks.length - 1 ? s.tickLast : ""} ah-label`}>
            <span>{m}</span>
            {i === marks.length - 1 && <span>100%</span>}
          </div>
        ))}
      </div>
      )}
    </div>
  );
}
