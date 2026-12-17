import { deserializeAddress } from "@meshsdk/core";

import type { Network } from "./deployments.js";
import { StreamError } from "./errors.js";

// Who gets paid: one address check for every write, and payroll lists pasted
// from a sheet or read from a CSV file. Both refuse anything unclear instead
// of guessing, since a guess here sends money.

/**
 * Throws unless `address` is a payment address on the right side of mainnet/testnet. Preview and Preprod share the
 * `addr_test1` prefix, so this can't tell one testnet from the other.
 */
export function checkAddress(address: string, mainnet: boolean, what = "recipient"): void {
  const prefix = mainnet ? "addr1" : "addr_test1";
  const other = mainnet ? "addr_test1" : "addr1";
  if (address.startsWith(other)) {
    throw new StreamError("WRONG_NETWORK", `${what} is a ${mainnet ? "testnet" : "mainnet"} address; this network needs ${prefix}…: ${address}`);
  }
  if (!address.startsWith(prefix)) throw new StreamError("BAD_STREAM", `${what} is not a payment address (${prefix}…): ${address}`);
  try {
    deserializeAddress(address);
  } catch {
    throw new StreamError("BAD_STREAM", `${what} is not an address: ${address}`);
  }
}

export type ParsedRecipients = {
  /** Ready for `createBatch({ recipients })`. Amounts are plain decimal strings. */
  recipients: { address: string; amount: string }[];
  /** Lines left out, with why. Show these: each is someone who won't be paid. */
  skipped: { line: number; text: string; reason: string }[];
};

const ADDRESS = /(?:^|[^0-9a-z_])((?:addr|addr_test|stake|stake_test)1[0-9a-z]+)(?![0-9a-z])/i;
const PLAIN = /^\d+(?:\.\d+)?$/;
const GROUPED = /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/;

/**
 * Payroll from pasted text or a CSV file's content: an address and an amount per line, in either order, split by
 * commas, tabs, semicolons or spaces. A heading line and `#` comments are ignored. "1,200.50" is read as one thousand
 * two hundred; a line with two possible amounts (such as "1,5"), a repeated address or an address of the other network
 * goes to `skipped`.
 */
export function parseRecipients(text: string, network: Network): ParsedRecipients {
  const out: ParsedRecipients = { recipients: [], skipped: [] };
  const firstLine = new Map<string, number>();
  let seenContent = false;
  text.replace(/^\uFEFF/, "").split(/\r?\n/).forEach((raw, i) => {
    const line = raw.replace(/"/g, "").trim();
    if (!line || line.startsWith("#")) return;
    const skip = (reason: string) => out.skipped.push({ line: i + 1, text: raw.trim(), reason });
    const heading = !seenContent;
    seenContent = true;
    const m = ADDRESS.exec(line);
    if (!m) {
      if (!(heading && /[a-z]/i.test(line) && !/\d/.test(line))) skip("no address");
      return;
    }
    const address = m[1]!.toLowerCase();
    const at = line.indexOf(m[1]!);
    const rest = `${line.slice(0, at)} ${line.slice(at + address.length)}`;
    const amounts = rest
      .split(/[\t;\s]+/)
      .map((p) => p.replace(/^,+|,+$/g, ""))
      .flatMap((p) => (GROUPED.test(p) ? [p] : p.split(",")))
      .filter((p) => PLAIN.test(p) || GROUPED.test(p));
    if (amounts.length === 0) return skip("no amount");
    if (amounts.length > 1) return skip(`more than one number (${amounts.join(" and ")})`);
    try {
      checkAddress(address, network === "mainnet", "address");
    } catch (e) {
      return skip((e as StreamError).code === "WRONG_NETWORK" ? `not a ${network} address` : "not a payment address");
    }
    const first = firstLine.get(address);
    if (first !== undefined) return skip(`same address as line ${first}`);
    const amount = amounts[0]!.replace(/,/g, "");
    if (/^0+(?:\.0+)?$/.test(amount)) return skip("amount is zero");
    firstLine.set(address, i + 1);
    out.recipients.push({ address, amount });
  });
  return out;
}
