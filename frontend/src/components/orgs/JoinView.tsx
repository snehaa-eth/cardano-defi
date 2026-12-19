"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ahead/Button";
import r from "@/components/region/Region.module.css";
import c from "@/components/streams/Create.module.css";
import { shortAddress } from "@/lib/format";
import { joinOrg } from "@/lib/orgClient";
import o from "./Orgs.module.css";
import { SignInCard } from "./OrgsView";
import { useOrgSession } from "./useOrgSession";

/**
 * An admin's invite link: sign in with the wallet the invite is for, then join. The server checks that the link's
 * admin key is one this browser proved, so a forwarded link is useless to anyone else.
 */
export function JoinView({ token }: { token: string }) {
  const router = useRouter();
  const session = useOrgSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const join = async () => {
    setBusy(true);
    setError(null);
    try {
      const org = await joinOrg(token);
      router.push(`/teams/${org.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  return (
    <main className={`${r.page} ${c.page}`}>
      <header className={`${r.head} ${c.head}`}>
        <div className={r.headText}>
          <h1 className={`${c.h1} ah-display`}>Join a team</h1>
          <p className={c.sub}>You were invited as an admin. You'll see the team's money and approve its payments.</p>
        </div>
      </header>
      {!token ? (
        <section className={o.caught}>
          <span>This link has no invite in it. Ask the admin who sent it for a new one.</span>
          <Link href="/teams" className={o.newTeam}>
            Your teams →
          </Link>
        </section>
      ) : session.keys === undefined ? null : !session.mine ? (
        <SignInCard session={session} why="Connect the wallet this invite was made for, and sign in." />
      ) : (
        <section className={c.card}>
          <p className={o.muted}>
            Joining as <span className={o.mono}>{shortAddress(session.mine.address)}</span>. If the invite is for another wallet, switch wallets in the
            top bar and sign in again.
          </p>
          {error && <p className={o.error}>{error}</p>}
          <Button glyph="→" busy={busy} disabled={busy} onClick={() => void join()}>
            Join
          </Button>
        </section>
      )}
    </main>
  );
}
