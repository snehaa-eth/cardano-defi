"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ahead/Button";
import f from "@/components/form/Form.module.css";
import { useStore } from "@/lib/store";
import { myTeams, type MyTeam } from "@/lib/teams";

/** Who pays: you, or one of your teams. Teams show once they are set up (their address is known). */
export function PayFrom({ value, onChange }: { value: string | null; onChange: (teamId: string | null) => void }) {
  const { network } = useStore();
  const [teams, setTeams] = useState<MyTeam[]>([]);
  useEffect(() => {
    const read = () => setTeams(myTeams().filter((t) => t.network === network && t.address));
    read();
    window.addEventListener("hf:teams", read);
    return () => window.removeEventListener("hf:teams", read);
  }, [network]);
  if (network === "mainnet") return null;
  return (
    <div className={f.field}>
      <span className="ah-label">Pay from</span>
      <div className={f.segment} style={{ flexWrap: "wrap", alignItems: "center" }} role="group" aria-label="Pay from">
        <Button size="small" kind={value === null ? "ticket" : "outline"} aria-pressed={value === null} onClick={() => onChange(null)}>
          You
        </Button>
        {teams.map((t) => (
          <Button key={t.id} size="small" kind={value === t.id ? "ticket" : "outline"} aria-pressed={value === t.id} onClick={() => onChange(t.id)}>
            {t.name}
          </Button>
        ))}
        {teams.length === 0 && (
          <Link href="/team" className={f.textAction}>
            Pay as a team
          </Link>
        )}
      </div>
    </div>
  );
}
