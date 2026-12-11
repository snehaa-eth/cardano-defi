/**
 * Names for addresses. There is no address book: the only name is "You", for the connected wallet's address, so rows
 * read "To You" rather than a hash. Everything else shows as a short address.
 */

let self: string | null = null;

/** The connected wallet's address reads as "You". Null when disconnected. */
export function registerSelf(address: string | null) {
  self = address;
}

export const contactName = (a: string) => (a !== "" && a === self ? "You" : null);
