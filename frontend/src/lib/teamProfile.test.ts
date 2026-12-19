import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanProfile, initials, MAX_DESCRIPTION, MAX_LOGO_CHARS, ProfileError, profileProblem } from "./teamProfile.ts";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

test("every detail is optional: blank or missing becomes null", () => {
  assert.deepEqual(cleanProfile({}), { description: null, logo: null, email: null });
  assert.deepEqual(cleanProfile({ description: "  ", logo: "", email: " " }), { description: null, logo: null, email: null });
});

test("details are trimmed and kept", () => {
  assert.deepEqual(cleanProfile({ description: " Pays the design team. ", logo: PNG, email: " ops@acme.io " }), {
    description: "Pays the design team.",
    logo: PNG,
    email: "ops@acme.io",
  });
});

test("a description over the limit is refused", () => {
  assert.throws(() => cleanProfile({ description: "x".repeat(MAX_DESCRIPTION + 1) }), ProfileError);
  assert.equal(cleanProfile({ description: "x".repeat(MAX_DESCRIPTION) }).description?.length, MAX_DESCRIPTION);
});

test("a malformed email is refused", () => {
  for (const bad of ["ops", "ops@acme", "ops @acme.io", "@acme.io", "a@b@c.io"]) assert.throws(() => cleanProfile({ email: bad }), ProfileError, bad);
});

test("the logo must be a PNG, JPEG or WebP data URL: never SVG, never a link", () => {
  assert.equal(cleanProfile({ logo: PNG.replace("png", "jpeg") }).logo?.startsWith("data:image/jpeg"), true);
  assert.equal(cleanProfile({ logo: PNG.replace("png", "webp") }).logo?.startsWith("data:image/webp"), true);
  for (const bad of ["data:image/svg+xml;base64,PHN2Zz4=", "https://acme.io/logo.png", "data:text/html;base64,PGI+", "data:image/png;base64,<script>"])
    assert.throws(() => cleanProfile({ logo: bad }), ProfileError, bad);
});

test("a logo over the size limit is refused", () => {
  assert.throws(() => cleanProfile({ logo: "data:image/png;base64," + "A".repeat(MAX_LOGO_CHARS) }), /too large/);
});

test("profileProblem gives the message, or null", () => {
  assert.equal(profileProblem({ email: "ops@acme.io" }), null);
  assert.match(profileProblem({ email: "nope" }) ?? "", /email/);
});

test("initials for a team without a logo", () => {
  assert.equal(initials("Acme Labs payroll"), "AL");
  assert.equal(initials("design"), "D");
  assert.equal(initials("  "), "T");
});
