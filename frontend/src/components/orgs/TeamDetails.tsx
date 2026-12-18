"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ahead/Button";
import f from "@/components/form/Form.module.css";
import c from "@/components/streams/Create.module.css";
import { updateTeam, type OrgView } from "@/lib/orgClient";
import { initials, LOGO_PX, MAX_DESCRIPTION, MAX_EMAIL, MAX_LOGO_CHARS, profileProblem, type TeamProfile } from "@/lib/teamProfile";
import o from "./Orgs.module.css";

export const EMPTY_PROFILE: TeamProfile = { description: null, logo: null, email: null };

/** The team's logo, or its initials on a tile when it has none. */
export function TeamLogo({ name, logo, size = 44 }: { name: string; logo: string | null; size?: number }) {
  const style = { width: size, height: size, fontSize: Math.round(size * 0.38) };
  // A data URL the server checked (PNG, JPEG or WebP): next/image adds nothing for it.
  // eslint-disable-next-line @next/next/no-img-element
  return logo ? <img src={logo} alt="" className={o.logo} style={style} /> : <span className={`${o.logo} ${o.logoBlank}`} style={style} aria-hidden="true">{initials(name)}</span>;
}

/** Read an image file and shrink it to a LOGO_PX square (cropped to the middle), as a WebP data URL, PNG if not. */
async function shrink(file: File): Promise<string> {
  if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) throw new Error("Pick a PNG, JPEG or WebP image.");
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = Object.assign(document.createElement("canvas"), { width: LOGO_PX, height: LOGO_PX });
  canvas.getContext("2d")!.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, LOGO_PX, LOGO_PX);
  bitmap.close();
  const webp = canvas.toDataURL("image/webp", 0.85);
  const url = webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/png");
  if (url.length > MAX_LOGO_CHARS) throw new Error("That image doesn't shrink small enough: try a simpler one.");
  return url;
}

/** Description, logo and contact email: the optional details of a team, for the New team form and for editing. */
export function ProfileFields({ name, value, onChange }: { name: string; value: TeamProfile; onChange: (p: TeamProfile) => void }) {
  const file = useRef<HTMLInputElement | null>(null);
  const [logoError, setLogoError] = useState<string | null>(null);
  const set = (patch: Partial<TeamProfile>) => onChange({ ...value, ...patch });
  const pick = async (input: HTMLInputElement) => {
    const chosen = input.files?.[0];
    input.value = "";
    if (!chosen) return;
    setLogoError(null);
    try {
      set({ logo: await shrink(chosen) });
    } catch (e) {
      setLogoError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <>
      <label className={c.field}>
        <span className="ah-label">Description · optional</span>
        <textarea
          className={`${c.input} ${o.textarea}`}
          value={value.description ?? ""}
          onChange={(e) => set({ description: e.target.value })}
          placeholder="Pays the design team every month."
          maxLength={MAX_DESCRIPTION}
          rows={3}
        />
        <span className={f.help}>
          {(value.description ?? "").length} / {MAX_DESCRIPTION}
        </span>
      </label>

      <div className={c.field}>
        <span className="ah-label">Logo · optional</span>
        <div className={o.logoRow}>
          <TeamLogo name={name || "Team"} logo={value.logo} size={56} />
          <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => void pick(e.currentTarget)} />
          <Button size="small" kind="outline" onClick={() => file.current?.click()}>
            {value.logo ? "Change" : "Upload"}
          </Button>
          {value.logo && (
            <button type="button" className={f.textAction} onClick={() => set({ logo: null })}>
              Remove
            </button>
          )}
        </div>
        <span className={logoError ? `${f.help} ${f.helpError}` : f.help}>{logoError ?? `PNG, JPEG or WebP. It's cropped to a square and shrunk to ${LOGO_PX} px.`}</span>
      </div>

      <label className={c.field}>
        <span className="ah-label">Contact email · optional</span>
        <input className={c.input} type="email" value={value.email ?? ""} onChange={(e) => set({ email: e.target.value })} placeholder="ops@acme.io" maxLength={MAX_EMAIL} />
        <span className={f.help}>For the team&apos;s admins to reach whoever runs it. Only admins see it.</span>
      </label>
    </>
  );
}

/** The team's name and details, with Edit for any admin. Nothing here touches the treasury or the chain. */
export function TeamDetailsCard({ org, canEdit, onSaved }: { org: OrgView; canEdit: boolean; onSaved: (org: OrgView) => void }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(org.name);
  const [profile, setProfile] = useState<TeamProfile>({ description: org.description, logo: org.logo, email: org.email });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const problem = !name.trim() ? "Give the team a name." : profileProblem(profile);
  const start = () => {
    setName(org.name);
    setProfile({ description: org.description, logo: org.logo, email: org.email });
    setError(null);
    setEditing(true);
  };
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      onSaved(await updateTeam(org.id, { name: name.trim(), description: profile.description ?? "", logo: profile.logo ?? "", email: profile.email ?? "" }));
      setEditing(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className={c.card}>
      <div className={c.cardHead}>
        <h2 className={c.cardTitle}>Team details</h2>
        {canEdit && !editing && (
          <Button size="small" kind="outline" onClick={start}>
            Edit
          </Button>
        )}
      </div>
      {editing ? (
        <>
          <label className={c.field}>
            <span className="ah-label">Name</span>
            <input className={c.input} value={name} onChange={(e) => setName(e.target.value)} maxLength={64} />
          </label>
          <ProfileFields name={name} value={profile} onChange={setProfile} />
          {(problem || error) && (
            <span className={`${f.help} ${f.helpError}`} role="alert">
              {error ?? problem}
            </span>
          )}
          <div className={o.actions}>
            <Button size="small" kind="outline" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button size="small" busy={busy} disabled={busy || Boolean(problem)} onClick={() => void save()}>
              Save
            </Button>
          </div>
        </>
      ) : (
        <div className={o.logoRow}>
          <TeamLogo name={org.name} logo={org.logo} size={56} />
          <dl className={o.details}>
            <dt>Name</dt>
            <dd>{org.name}</dd>
            <dt>Description</dt>
            <dd>{org.description ?? <span className={o.muted}>None</span>}</dd>
            <dt>Contact</dt>
            <dd>{org.email ? <a href={`mailto:${org.email}`}>{org.email}</a> : <span className={o.muted}>None</span>}</dd>
          </dl>
        </div>
      )}
    </section>
  );
}
