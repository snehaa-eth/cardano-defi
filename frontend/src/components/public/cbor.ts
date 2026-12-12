/**
 * A small decoder for Plutus data in CBOR (an inline datum as the chain provider returns it), so the public stream
 * page can read a stream's datum in the browser without loading MeshJS. It gives Mesh's JSON data shape:
 * `{ constructor, fields }`, `{ int }`, `{ bytes }`, `{ list }`, `{ map: [{ k, v }] }`, with ints as bigint.
 *
 * Pure, no imports: `node --test` runs it as is.
 */

export type PlutusJson =
  | { constructor: number; fields: PlutusJson[] }
  | { int: bigint }
  | { bytes: string }
  | { list: PlutusJson[] }
  | { map: { k: PlutusJson; v: PlutusJson }[] };

const BREAK = Symbol("break");

const hexToBytes = (h: string): Uint8Array => {
  const clean = h.trim().toLowerCase();
  if (clean.length % 2 !== 0 || /[^0-9a-f]/.test(clean)) throw new Error("Not hex");
  return Uint8Array.from(clean.match(/../g) ?? [], (b) => parseInt(b, 16));
};
const bytesToHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

/** Decode one Plutus data value from CBOR hex. Throws on anything that isn't well-formed Plutus data. */
export function decodePlutusData(hex: string): PlutusJson {
  const buf = hexToBytes(hex);
  let pos = 0;

  const byte = () => {
    if (pos >= buf.length) throw new Error("CBOR ended early");
    return buf[pos++]!;
  };

  /** The argument of a head: small values inline, else the next 1/2/4/8 bytes; null for indefinite length. */
  const arg = (info: number): bigint | null => {
    if (info < 24) return BigInt(info);
    if (info === 31) return null;
    const n = info === 24 ? 1 : info === 25 ? 2 : info === 26 ? 4 : info === 27 ? 8 : -1;
    if (n < 0) throw new Error(`Bad CBOR length ${info}`);
    let v = 0n;
    for (let i = 0; i < n; i++) v = (v << 8n) | BigInt(byte());
    return v;
  };

  const len = (v: bigint | null): number => {
    if (v === null) throw new Error("Indefinite length not allowed here");
    if (v > BigInt(buf.length)) throw new Error("CBOR length past the end");
    return Number(v);
  };

  const take = (n: number) => {
    if (pos + n > buf.length) throw new Error("CBOR ended early");
    const out = buf.slice(pos, pos + n);
    pos += n;
    return out;
  };

  /** A byte string, definite or as indefinite chunks (Plutus splits bytes over 64 into chunks). */
  const bytesOf = (info: number): Uint8Array => {
    const a = arg(info);
    if (a !== null) return take(len(a));
    const parts: Uint8Array[] = [];
    for (;;) {
      const h = byte();
      if (h === 0xff) break;
      if (h >> 5 !== 2) throw new Error("Bad chunk in indefinite bytes");
      parts.push(take(len(arg(h & 31))));
    }
    const out = new Uint8Array(parts.reduce((t, p) => t + p.length, 0));
    let o = 0;
    for (const p of parts) {
      out.set(p, o);
      o += p.length;
    }
    return out;
  };

  const items = (info: number, one: () => PlutusJson | typeof BREAK): PlutusJson[] => {
    const a = arg(info);
    const out: PlutusJson[] = [];
    if (a === null) {
      for (;;) {
        const v = one();
        if (v === BREAK) break;
        out.push(v);
      }
    } else {
      for (let i = 0, n = len(a); i < n; i++) {
        const v = one();
        if (v === BREAK) throw new Error("Unexpected break");
        out.push(v);
      }
    }
    return out;
  };

  const value = (): PlutusJson | typeof BREAK => {
    const h = byte();
    if (h === 0xff) return BREAK;
    const major = h >> 5;
    const info = h & 31;
    switch (major) {
      case 0:
        return { int: arg(info) ?? 0n };
      case 1:
        return { int: -1n - (arg(info) ?? 0n) };
      case 2:
        return { bytes: bytesToHex(bytesOf(info)) };
      case 4:
        return { list: items(info, value) };
      case 5: {
        const a = arg(info);
        const out: { k: PlutusJson; v: PlutusJson }[] = [];
        for (let i = 0; a === null || i < len(a); i++) {
          const k = value();
          if (k === BREAK) {
            if (a === null) break;
            throw new Error("Unexpected break");
          }
          const v = value();
          if (v === BREAK) throw new Error("Odd map");
          out.push({ k, v });
        }
        return { map: out };
      }
      case 6: {
        const tag = arg(info);
        if (tag === null) throw new Error("Bad tag");
        if (tag >= 121n && tag <= 127n) return { constructor: Number(tag - 121n), fields: listOf(value()) };
        if (tag >= 1280n && tag <= 1400n) return { constructor: Number(tag - 1280n + 7n), fields: listOf(value()) };
        if (tag === 102n) {
          const pair = listOf(value());
          const c = pair[0];
          if (!c || !("int" in c)) throw new Error("Bad general constructor");
          return { constructor: Number(c.int), fields: listOf(pair[1] ?? { list: [] }) };
        }
        if (tag === 2n || tag === 3n) {
          const h2 = byte();
          if (h2 >> 5 !== 2) throw new Error("Bad bignum");
          let v = 0n;
          for (const b of bytesOf(h2 & 31)) v = (v << 8n) | BigInt(b);
          return { int: tag === 2n ? v : -1n - v };
        }
        throw new Error(`Unsupported CBOR tag ${tag}`);
      }
      default:
        throw new Error(`Not Plutus data (CBOR major type ${major})`);
    }
  };

  function listOf(v: PlutusJson | typeof BREAK): PlutusJson[] {
    if (v === BREAK || !("list" in v)) throw new Error("Expected a list");
    return v.list;
  }

  const out = value();
  if (out === BREAK) throw new Error("Unexpected break");
  return out;
}
