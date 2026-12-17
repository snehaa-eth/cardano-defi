"use client";

import Link from "next/link";
import s from "./Team.module.css";
import { useNeedsYou } from "./useNeedsYou";

/** On the dashboard: a team is waiting for this person. Nothing at all otherwise. */
export function TeamStrip() {
  const [first, ...more] = useNeedsYou();
  if (!first) return null;
  return (
    <Link href={more.length ? "/team?all=1" : `/r/${first.request.id}`} className={s.strip}>
      <span>
        <b>{first.team} needs you</b>
        {more.length ? ` and ${more.length} more` : `: ${first.request.title}`}
      </span>
      <span className={s.stripGo}>Review →</span>
    </Link>
  );
}
