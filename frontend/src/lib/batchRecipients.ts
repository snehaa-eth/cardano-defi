/**
 * Batch payroll recipients: one array of rows, filled by the row form, a pasted list or a CSV file, all the same way.
 * Amounts stay text while typing and become raw units (bigint) only in toStreamInputs, so "1000.5" never meets a float.
 */
import { tryRaw, TOKEN_DECIMALS } from "./format.ts";
import { BATCH_MAX } from "./stream.ts";

export interface RecipientRow {
  /** Stable React key: survives removing other rows. */
  id: string;
  /** addr_test1… */
  address: string;
  /** As typed: "1000", "250.5". */
  amount: string;
}

export interface RowErrors {
  address?: string;
  amount?: string;
}

let seq = 0;
export const newRowId = () => `r${Date.now().toString(36)}${(seq++).toString(36)}`;
export const emptyRow = (amount = ""): RecipientRow => ({ id: newRowId(), address: "", amount });
const isBlank = (r: RecipientRow) => r.address.trim() === "";

// ----- Address check: real bech32 decoding (checksum), then the Shelley header ---------------------------------------

const CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];

function polymod(values: number[]): number {
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk ^= GEN[i]!;
  }
  return chk;
}

/** Decodes bech32 (no length cap: Cardano addresses exceed BIP-173's 90). Null if the checksum or characters fail. */
export function bech32Decode(s: string): { hrp: string; bytes: number[] } | null {
  if (s !== s.toLowerCase() && s !== s.toUpperCase()) return null;
  const str = s.toLowerCase();
  const sep = str.lastIndexOf("1");
  if (sep < 1 || sep + 7 > str.length) return null;
  const hrp = str.slice(0, sep);
  const data: number[] = [];
  for (const c of str.slice(sep + 1)) {
    const v = CHARSET.indexOf(c);
    if (v < 0) return null;
    data.push(v);
  }
  const expanded = [...[...hrp].map((c) => c.charCodeAt(0) >> 5), 0, ...[...hrp].map((c) => c.charCodeAt(0) & 31)];
  if (polymod([...expanded, ...data]) !== 1) return null;
  // 5-bit groups to bytes.
  const bytes: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const v of data.slice(0, -6)) {
    acc = (acc << 5) | v;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((acc >> bits) & 0xff);
    }
  }
  return { hrp, bytes };
}

/** Why `address` can't receive a stream on the network (a testnet, or mainnet when `mainnet`), or null if it can. */
export function addressProblem(address: string, networkLabel = "this testnet", mainnet = false): string | null {
  const a = address.trim();
  const prefix = mainnet ? "addr1" : "addr_test1";
  if (!a) return "Enter an address.";
  if (/^stake(_test)?1/i.test(a)) return `That's a stake address. Paste a payment address (${prefix}…).`;
  if (!mainnet && /^addr1/i.test(a)) return `That's a mainnet address. This app runs on ${networkLabel}: use addr_test1…`;
  if (mainnet && /^addr_test1/i.test(a)) return "That's a testnet address. On Mainnet use an addr1… address.";
  if (!a.toLowerCase().startsWith(prefix)) return `A Cardano ${mainnet ? "mainnet" : "testnet"} address starts with ${prefix}.`;
  const d = bech32Decode(a);
  if (!d || d.hrp !== prefix.slice(0, -1)) return "Not a valid address: a character is wrong or missing.";
  const header = d.bytes[0];
  if (header === undefined) return "Not a valid address.";
  const type = header >> 4;
  const net = header & 0x0f;
  // Shelley payment addresses: base (0–3), pointer (4–5), enterprise (6–7). Network id 0 is every testnet, 1 mainnet.
  if (type > 7) return "That address can't hold tokens. Paste a payment address.";
  if (net !== (mainnet ? 1 : 0)) return "That address is for another network.";
  const want = type <= 3 ? 57 : type <= 5 ? null : 29;
  if (want !== null && d.bytes.length !== want) return "Not a valid address: wrong length.";
  return null;
}

/** Why `amount` isn't a streamable amount, or null if it is. */
export function amountProblem(amount: string): string | null {
  const a = amount.trim();
  if (!a) return "Enter an amount.";
  const plain = a.replace(/,/g, "");
  if (!/^\d+(\.\d+)?$/.test(plain)) return "Use a plain number, like 1000 or 250.5.";
  if ((plain.split(".")[1] ?? "").length > TOKEN_DECIMALS) return `At most ${TOKEN_DECIMALS} decimals.`;
  const raw = tryRaw(plain);
  if (raw === null) return "Use a plain number, like 1000 or 250.5.";
  if (raw === 0n) return "Must be above zero.";
  return null;
}

// ----- Pasted text and CSV --------------------------------------------------------------------------------------------

export interface ParsedList {
  rows: { address: string; amount: string }[];
  /** Lines that held something but not a recipient (a header is skipped silently). */
  skipped: { line: number; text: string; reason: string }[];
}

const ADDRESS_RE = /\b((?:addr|addr_test|stake|stake_test)1[0-9a-z]+)\b/i;
const THOUSANDS_RE = /^\d{1,3}(,\d{3})+(\.\d+)?$/;

/**
 * One recipient per line, address and amount in either order, separated by commas, tabs, semicolons or spaces:
 * pasted from a sheet, typed, or a CSV file's text. Quotes are dropped, "1,000.50" is read as one thousand, and a
 * first line with no address (e.g. "address,amount") counts as a header.
 */
export function parseRecipientList(text: string): ParsedList {
  const out: ParsedList = { rows: [], skipped: [] };
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  lines.forEach((raw, i) => {
    const line = raw.replace(/"/g, "").trim();
    if (!line || line.startsWith("#")) return;
    const m = ADDRESS_RE.exec(line);
    if (!m) {
      const firstContent = lines.slice(0, i).every((l) => !l.trim());
      if (!(firstContent && /[a-z]/i.test(line))) out.skipped.push({ line: i + 1, text: raw.trim(), reason: "no address" });
      return;
    }
    const address = m[1]!;
    // What's left once the address is out, without the separators that stood next to it: "750", "1,200.75", "5".
    const rest = (line.slice(0, m.index) + " " + line.slice(m.index + address.length)).replace(/^[\s,;]+|[\s,;]+$/g, "");
    const parts = rest
      .split(/[\t;]+|\s+/)
      .flatMap((p) => (THOUSANDS_RE.test(p) ? [p] : p.split(",")))
      .map((p) => p.trim())
      .filter(Boolean);
    const amount = parts.find((p) => /^\d+(\.\d+)?$/.test(p) || THOUSANDS_RE.test(p));
    if (!amount) {
      out.skipped.push({ line: i + 1, text: raw.trim(), reason: "no amount" });
      return;
    }
    out.rows.push({ address, amount: amount.replace(/,/g, "") });
  });
  return out;
}

export interface MergeResult {
  rows: RecipientRow[];
  added: number;
  /** Didn't fit under the batch cap. */
  dropped: number;
  /** Already in the list: same address. */
  duplicates: number;
}

/** Adds `incoming` to `current`: blank rows are filled first, addresses already listed are skipped, the cap holds. */
export function mergeRows(current: RecipientRow[], incoming: { address: string; amount: string }[], max = BATCH_MAX): MergeResult {
  const rows = [...current];
  const seen = new Set(rows.filter((r) => !isBlank(r)).map((r) => r.address.trim()));
  let added = 0;
  let dropped = 0;
  let duplicates = 0;
  for (const inc of incoming) {
    const address = inc.address.trim();
    if (seen.has(address)) {
      duplicates++;
      continue;
    }
    const blank = rows.findIndex(isBlank);
    if (blank >= 0) rows[blank] = { ...rows[blank]!, address, amount: inc.amount };
    else if (rows.length < max) rows.push({ id: newRowId(), address, amount: inc.amount });
    else {
      dropped++;
      continue;
    }
    seen.add(address);
    added++;
  }
  return { rows, added, dropped, duplicates };
}

/** Per-row field errors, keyed by row id. A row with no errors is absent. */
export function validateRows(rows: RecipientRow[], networkLabel?: string, mainnet = false): Record<string, RowErrors> {
  const errors: Record<string, RowErrors> = {};
  const firstAt = new Map<string, number>();
  rows.forEach((r, i) => {
    const e: RowErrors = {};
    const address = r.address.trim();
    e.address = addressProblem(address, networkLabel, mainnet) ?? undefined;
    if (!e.address) {
      const first = firstAt.get(address);
      if (first !== undefined) e.address = `Already in row ${first + 1}.`;
      else firstAt.set(address, i);
    }
    e.amount = amountProblem(r.amount) ?? undefined;
    if (e.address || e.amount) errors[r.id] = e;
  });
  return errors;
}

/** The rows as stream inputs, amounts in raw units. Throws if any row is invalid: validate first. */
export function toStreamInputs(rows: RecipientRow[], mainnet = false): { recipient: string; amount: bigint }[] {
  const errors = validateRows(rows, undefined, mainnet);
  const bad = rows.findIndex((r) => errors[r.id]);
  if (bad >= 0) throw new Error(`Row ${bad + 1}: ${errors[rows[bad]!.id]!.address ?? errors[rows[bad]!.id]!.amount}`);
  return rows.map((r) => ({ recipient: r.address.trim(), amount: tryRaw(r.amount.replace(/,/g, ""))! }));
}
