import Link from "next/link";
import type { ReactNode } from "react";
import s from "./Region.module.css";

/**
 * The header on every app page, as on the dashboard: a pill kicker with a live dot (or a back link), the H1, one line
 * under it, and the page's actions on the right.
 */
export function PageHead({
  kicker,
  back,
  title,
  sub,
  actions,
  live = true,
}: {
  kicker?: ReactNode;
  /** A back link shown as the kicker pill (e.g. ["/streams", "My streams"]). */
  back?: [href: string, label: string];
  title: ReactNode;
  sub?: ReactNode;
  actions?: ReactNode;
  live?: boolean;
}) {
  return (
    <header className={`${s.head} ${s.pageHead}`}>
      <div className={s.headText}>
        {back ? (
          <Link href={back[0]} className={s.kickerPill}>
            <span className="ah-glyph" aria-hidden="true">
              ←
            </span>
            {back[1]}
          </Link>
        ) : (
          kicker && (
            <span className={s.kickerPill}>
              {live && <span className={s.liveDot} aria-hidden="true" />}
              {kicker}
            </span>
          )
        )}
        <h1 className={`${s.title} ah-display`}>{title}</h1>
        {sub && <p className={s.sub}>{sub}</p>}
      </div>
      {actions && <div className={s.pageActions}>{actions}</div>}
    </header>
  );
}
