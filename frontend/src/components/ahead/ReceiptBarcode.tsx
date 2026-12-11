import { hashBits } from "@/lib/stream";
import s from "./Ticket.module.css";

/**
 * The receipt barcode: the 256 bits of a hash (the stream's creating transaction), one 2-unit slot per bit after an
 * 8-unit quiet zone, a 1.5-unit bar for each set bit. Never lime. The caption names the receipt NFT.
 */
export function ReceiptBarcode({ hash, caption }: { hash: string; caption: string }) {
  const bits = hashBits(hash);
  return (
    <div className={s.barcode}>
      <svg className={s.bars} viewBox="0 0 528 28" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        {bits.map((on, i) => (on ? <rect key={i} x={8 + i * 2} y={0} width={1.5} height={28} fill="currentColor" /> : null))}
      </svg>
      <span className={s.caption}>{caption}</span>
    </div>
  );
}
