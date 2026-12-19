"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import h from "@/components/dashboard/Hero.module.css";
import { Water } from "@/components/motion/Water";
import { Button } from "@/components/ahead/Button";
import f from "@/components/form/Form.module.css";
import r from "@/components/region/Region.module.css";
import c from "@/components/streams/Create.module.css";
import { NETWORKS } from "@/lib/networks";
import { adminKeyHash, MAX_ADMINS, MAX_ORG_NAME, MIN_ADMINS, suggestedThreshold, treasury, warnings } from "@/lib/org";
import { createOrg, inviteLink, type OrgView } from "@/lib/orgClient";
import { useStore } from "@/lib/store";
import o from "./Orgs.module.css";
import { SignInCard } from "./OrgsView";
import { EMPTY_PROFILE, ProfileFields, TeamLogo } from "./TeamDetails";
import { useOrgSession } from "./useOrgSession";
import { profileProblem, type TeamProfile } from "@/lib/teamProfile";

type Admin = { address: string; label: string };
const STEPS = ["Details", "Admins", "Signatures", "Review"] as const;

/** What a warning means, in a sentence an admin can act on. */
export const WARNING_TEXT = {
  ALL_REQUIRED: "Every admin must approve every payment. If one admin loses their wallet, the team's money is stuck for good.",
  SINGLE_SIGNER: "Any one admin can move all the money alone. There is no real group approval.",
} as const;

/**
 * Create a team: a name (with an optional description, logo and contact email), its admins' wallet addresses, and how many of them must sign (a majority is
 * suggested: 3 of 5). The review shows the treasury address the admins and threshold make; creating it costs nothing
 * on chain. Then each other admin gets a one-time invite link to join.
 */
export function NewOrgView() {
  const { network, me } = useStore();
  const session = useOrgSession();
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [profile, setProfile] = useState<TeamProfile>(EMPTY_PROFILE);
  const [admins, setAdmins] = useState<Admin[]>([{ address: "", label: "" }, { address: "", label: "" }, { address: "", label: "" }]);
  const [threshold, setThreshold] = useState<number | null>(null);
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<{ org: OrgView; invites: { address: string; token: string }[] } | null>(null);

  // The signed-in wallet is the first admin: the server only creates an org its creator is an admin of.
  useEffect(() => {
    if (me) setAdmins((rows) => (rows.some((a) => a.address === me) ? rows : [{ address: me, label: "Me" }, ...rows.slice(1)]));
  }, [me]);

  const n = admins.length;
  const m = threshold ?? suggestedThreshold(n);
  const keyProblems = admins.map((a) => {
    if (!a.address) return "Enter an address.";
    try {
      adminKeyHash(a.address, network);
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
  });
  const hashes = keyProblems.every((p) => p === null) ? admins.map((a) => adminKeyHash(a.address, network)) : null;
  const duplicate = hashes && new Set(hashes).size !== hashes.length;
  const preview = useMemo(() => (hashes && !duplicate && m >= 1 && m <= n ? treasury(hashes, m, network) : null), [hashes?.join(), duplicate, m, n, network]);
  const warn = warnings(m, n);

  const problem = [
    !name.trim() ? "Give the team a name." : new TextEncoder().encode(name).length > MAX_ORG_NAME ? `Keep the name under ${MAX_ORG_NAME} bytes.` : profileProblem(profile),
    keyProblems.find((p) => p) ?? (duplicate ? "An admin appears twice." : !admins.some((a) => a.address === me) ? "Include your own wallet: you'll make the first proposals." : null),
    m < 1 || m > n ? `Pick between 1 and ${n} signatures.` : warn.length > 0 && !ack ? "Confirm the warning above to go on." : null,
    null,
  ];

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const out = await createOrg({ name: name.trim(), network, threshold: m, admins: admins.map((a) => ({ address: a.address, label: a.label.trim() || undefined })), ...profile });
      setMade(out);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const setAdmin = (i: number, patch: Partial<Admin>) => setAdmins((rows) => rows.map((a, j) => (j === i ? { ...a, ...patch } : a)));

  return (
    <main className={`${r.page} ${c.page}`}>
      <header className={`${r.head} ${c.head}`}>
        <div className={r.headText}>
          <span className={c.kickerPill}>
            <span className={c.liveDot} aria-hidden="true" />
            New team · Cardano {NETWORKS[network].label}
          </span>
          <h1 className={`${c.h1} ah-display`}>Create a team</h1>
          <p className={c.sub}>A shared wallet that pays only when enough admins approve. Creating it is free: nothing happens on Cardano until you add funds.</p>
        </div>
      </header>

      {session.keys === undefined ? null : !session.mine ? (
        <SignInCard session={session} why="You'll be the team's first admin, so the app needs to know your key." />
      ) : made ? (
        <section className={c.card}>
          <div className={c.cardHead}>
            <h2 className={c.cardTitle}>{made.org.name} is ready</h2>
            <span className={c.cardMeta}>
              {made.org.threshold} of {made.org.admins.length}
            </span>
          </div>
          <p className={o.muted}>Send each admin their own link. A link works once, for that admin's wallet, for 14 days.</p>
          <div className={o.invites}>
            {made.invites.map((inv) => {
              const link = inviteLink(inv.token);
              const label = admins.find((a) => a.address === inv.address)?.label;
              return (
                <div key={inv.token} className={o.invite}>
                  <span>
                    <b>{label || "Admin"}</b> <span className={o.mono}>{inv.address.slice(0, 24)}…</span>
                    <br />
                    <span className={o.mono}>{link}</span>
                  </span>
                  <Button size="small" kind="outline" onClick={() => void navigator.clipboard.writeText(link)}>
                    Copy
                  </Button>
                </div>
              );
            })}
          </div>
          <Link href={`/teams/${made.org.id}`}>Open the team →</Link>
        </section>
      ) : (
        <section className={c.card}>
          <ol className={o.stepper} aria-label="Steps">
            {STEPS.map((s, i) => (
              <li key={s} className={o.stepItem} data-state={i < step ? "done" : i === step ? "on" : "todo"} aria-current={i === step ? "step" : undefined}>
                <button type="button" className={o.stepDot} disabled={i >= step} onClick={() => setStep(i)} aria-label={`${s}${i < step ? ", done: go back" : ""}`}>
                  {i < step ? "✓" : i + 1}
                </button>
                <span className={o.stepLabel}>{s}</span>
              </li>
            ))}
          </ol>

          {step === 0 && (
            <>
              <label className={c.field}>
                <span className="ah-label">Team name · shown to admins only</span>
                <input className={c.input} value={name} onChange={(e) => setName(e.target.value)} placeholder="Acme Labs payroll" maxLength={MAX_ORG_NAME} autoFocus />
              </label>
              <ProfileFields name={name} value={profile} onChange={setProfile} />
            </>
          )}

          {step === 1 && (
            <div className={c.field}>
              <span className="ah-label">
                Admins · {MIN_ADMINS} to {MAX_ADMINS} wallets
              </span>
              {admins.map((a, i) => (
                <div key={i} className={o.adminRow}>
                  <input
                    className={`${c.input} ${c.mono}`}
                    value={a.address}
                    onChange={(e) => setAdmin(i, { address: e.target.value.trim() })}
                    placeholder={network === "mainnet" ? "addr1…" : "addr_test1…"}
                    spellCheck={false}
                    aria-label={`Admin ${i + 1} address`}
                    aria-invalid={Boolean(a.address && keyProblems[i])}
                  />
                  <input className={c.input} value={a.label} onChange={(e) => setAdmin(i, { label: e.target.value })} placeholder="Name (optional)" aria-label={`Admin ${i + 1} name`} />
                  <button type="button" className={c.splitRemove} onClick={() => setAdmins((rows) => rows.filter((_, j) => j !== i))} disabled={n <= MIN_ADMINS} aria-label={`Remove admin ${i + 1}`}>
                    ×
                  </button>
                </div>
              ))}
              <span className={f.fieldFoot}>
                <span className={f.help}>{admins.map((a, i) => (a.address && keyProblems[i] ? `Admin ${i + 1}: ${keyProblems[i]}` : null)).find(Boolean) ?? `${n} admins`}</span>
                {n < MAX_ADMINS && (
                  <button type="button" className={f.textAction} onClick={() => setAdmins((rows) => [...rows, { address: "", label: "" }])}>
                    Add admin
                  </button>
                )}
              </span>
            </div>
          )}

          {step === 2 && (
            <div className={c.field}>
              <span className="ah-label">Approvals each payment needs</span>
              <div className={o.pickFaces} role="group" aria-label={`${m} of ${n} approve each payment. Tap a face to change it.`}>
                {admins.map((a, i) => (
                  <button
                    key={i}
                    type="button"
                    className={`${o.pickFace} ${i < m ? o.pickFaceOn : ""}`}
                    style={{ "--i": i } as CSSProperties}
                    aria-pressed={i < m}
                    aria-label={`${i + 1} of ${n}`}
                    onClick={() => (setThreshold(i + 1), setAck(false))}
                  >
                    {i < m ? "✓" : (a.label || "·").slice(0, 1).toUpperCase()}
                  </button>
                ))}
                <span className={o.pickText}>
                  <b>
                    {m} of {n}
                  </b>{" "}
                  approve each payment
                </span>
              </div>
              <div className={o.threshold} role="group" aria-label="Threshold">
                {Array.from({ length: n }, (_, i) => i + 1).map((k) => (
                  <Button key={k} size="small" kind={m === k ? "ticket" : "outline"} aria-pressed={m === k} onClick={() => (setThreshold(k), setAck(false))}>
                    {k} of {n}
                    {k === suggestedThreshold(n) ? " · suggested" : ""}
                  </Button>
                ))}
              </div>
              <p className={o.muted}>A majority keeps the money safe if one wallet is stolen, and usable if one is lost.</p>
              {warn.map((w) => (
                <p key={w} className={o.warn}>
                  {WARNING_TEXT[w]}
                </p>
              ))}
              {warn.length > 0 && (
                <label className={o.muted}>
                  <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} /> I understand, use {m} of {n}
                </label>
              )}
            </div>
          )}

          {step === 3 && preview && (
            <div className={`${h.tank} ${o.miniTank} ${o.previewTank}`} aria-hidden="true">
              <span className={o.miniText}>
                <span className={o.miniTop}>
                  <TeamLogo name={name} logo={profile.logo} size={36} />
                  <span className={o.miniName}>{name.trim()}</span>
                  <span className={o.miniM}>
                    {m}/{n}
                  </span>
                </span>
                <span className={`${o.miniFigure} ah-display`}>$0.00</span>
                <span className={o.miniFoot}>
                  <span className={o.tankFaces}>
                    {admins.map((a, i) => (
                      <span key={i} className={`${o.tankFace} ${o.tankFaceOn}`} style={{ "--i": i } as CSSProperties}>
                        {(a.label || "·").slice(0, 1).toUpperCase()}
                      </span>
                    ))}
                  </span>
                  <span className={o.miniCalm}>Add funds once it&apos;s made</span>
                </span>
              </span>
              <Water level={9} bubbles={false} />
            </div>
          )}
          {step === 3 && preview && (
            <dl className={c.rows}>
              <div className={c.row}>
                <dt>Team</dt>
                <dd className={o.logoRow}>
                  <TeamLogo name={name} logo={profile.logo} size={32} />
                  {name.trim()}
                </dd>
              </div>
              {profile.description?.trim() && (
                <div className={c.row}>
                  <dt>Description</dt>
                  <dd>{profile.description.trim()}</dd>
                </div>
              )}
              {profile.email?.trim() && (
                <div className={c.row}>
                  <dt>Contact</dt>
                  <dd>{profile.email.trim()}</dd>
                </div>
              )}
              <div className={c.row}>
                <dt>Network</dt>
                <dd>{NETWORKS[network].label}</dd>
              </div>
              <div className={c.row}>
                <dt>Signatures</dt>
                <dd>
                  {m} of {n}
                </dd>
              </div>
              {admins.map((a, i) => (
                <div key={i} className={c.row}>
                  <dt>{a.label || `Admin ${i + 1}`}</dt>
                  <dd className={o.mono}>{a.address.slice(0, 20)}…</dd>
                </div>
              ))}
              <div className={`${c.row} ${c.rowTotal}`}>
                <dt>Team wallet address</dt>
                <dd className={o.mono}>{preview.address}</dd>
              </div>
            </dl>
          )}
          {step === 3 && (
            <p className={o.muted}>
              The address is fixed by the admins and the threshold: changing either later means a new treasury. Anyone can send to it; spending
              from it needs {m} signatures.
            </p>
          )}

          {problem[step] && (
            <span className={`${f.help} ${f.helpError}`} role="alert">
              <span className={f.swatch} aria-hidden="true" />
              {problem[step]}
            </span>
          )}
          {error && <p className={o.error}>{error}</p>}
          <div className={o.actions}>
            {step > 0 && (
              <Button kind="outline" size="small" onClick={() => setStep(step - 1)}>
                Back
              </Button>
            )}
            {step < 3 ? (
              <Button size="small" glyph="→" disabled={Boolean(problem[step])} onClick={() => setStep(step + 1)}>
                Next
              </Button>
            ) : (
              <Button size="small" glyph="→" busy={busy} disabled={busy || !preview} onClick={() => void create()}>
                Create team
              </Button>
            )}
          </div>
        </section>
      )}
    </main>
  );
}
