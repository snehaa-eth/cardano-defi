/**
 * A team's details beyond its name: a short description, a logo and a contact email, all optional. The form and the
 * server both check them here. Admins see them; nothing of it goes on chain.
 *
 * The logo is an image the browser has already shrunk (`LOGO_PX` square) and sent as a data URL. Only PNG, JPEG and WebP
 * are taken, never SVG, which can carry script.
 */

export type TeamProfile = { description: string | null; logo: string | null; email: string | null };

export const MAX_DESCRIPTION = 280;
export const MAX_EMAIL = 254;
/** The longest logo data URL kept: a 128 px image is well under it. */
export const MAX_LOGO_CHARS = 60_000;
export const LOGO_PX = 128;

const LOGO = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
// One @, a dot in the domain, no spaces: enough to catch a typo, without pretending to be RFC 5322.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class ProfileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProfileError";
  }
}

const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

/** The details as given, checked and trimmed (blank becomes null). Throws ProfileError on the first problem. */
export function cleanProfile(input: { description?: unknown; logo?: unknown; email?: unknown }): TeamProfile {
  const description = text(input.description);
  if (description && description.length > MAX_DESCRIPTION) throw new ProfileError(`Keep the description under ${MAX_DESCRIPTION} characters.`);
  const email = text(input.email);
  if (email && (email.length > MAX_EMAIL || !EMAIL.test(email))) throw new ProfileError("That contact email doesn't look right.");
  const logo = text(input.logo);
  if (logo && !LOGO.test(logo)) throw new ProfileError("The logo must be a PNG, JPEG or WebP image.");
  if (logo && logo.length > MAX_LOGO_CHARS) throw new ProfileError("The logo is too large: pick a smaller image.");
  return { description, logo, email };
}

/** The first problem with these details, for the form, or null. */
export function profileProblem(input: { description?: unknown; logo?: unknown; email?: unknown }): string | null {
  try {
    cleanProfile(input);
    return null;
  } catch (e) {
    return e instanceof ProfileError ? e.message : String(e);
  }
}

/** The first letters of a name, for a team without a logo. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? "") + (words[1]?.[0] ?? "")).toUpperCase() || "T";
}
