"use client";

import Link from "next/link";
import { TokenIcon } from "@/components/ahead/TokenIcon";
import r from "@/components/region/Region.module.css";
import { spanLabel, TEMPLATE_GROUPS, TEMPLATES, type StreamTemplate } from "@/lib/templates";
import t from "./Templates.module.css";

const GROUP_ICON: Record<StreamTemplate["group"], string> = { people: "☺", vesting: "◔", things: "⌂" };

/** The template's schedule as a bar: the cliff hatched, then the stream flowing to the end. */
function Timeline({ tpl }: { tpl: StreamTemplate }) {
  const cliff = (tpl.cliffDays / tpl.days) * 100;
  return (
    <div className={t.timeline} aria-hidden="true">
      <div className={t.track}>
        {tpl.cliffDays > 0 && <span className={t.cliff} style={{ width: `${cliff}%` }} />}
        <span className={t.flow} style={{ left: `${cliff}%` }} />
      </div>
      <div className={t.ticks}>
        <span>Today</span>
        {/* Labelled only where it has room between "Today" and the end; the cliff chip above always says it. */}
        {cliff >= 24 && cliff <= 76 && <span style={{ left: `${cliff}%` }} className={t.tickMid}>Cliff · {spanLabel(tpl.cliffDays)}</span>}
        <span>{spanLabel(tpl.days)}</span>
      </div>
    </div>
  );
}

/**
 * Templates: common agreements (salary, grant, vesting, subscription, rent…) as ready-made terms. "Use template"
 * opens Create with the form filled (?template=id); the sender adds the recipient and signs. Same stream contract.
 */
export function TemplatesView() {
  return (
    <main className={`${r.page} ${t.page}`}>
      <header className={t.hero}>
        <span className={t.kicker}>Same contract, ready-made terms</span>
        <h1 className={`${r.title} ah-display`}>Templates</h1>
        <p className={t.sub}>Pick an agreement and the create form fills itself: token, amount, length and cliff. Add who gets paid, change anything, sign.</p>
      </header>

      {TEMPLATE_GROUPS.map((g) => (
        <section key={g.id} className={t.group} aria-labelledby={`tg-${g.id}`}>
          <div className={t.groupHead}>
            <h2 id={`tg-${g.id}`} className={t.groupTitle}>
              <span className={t.groupIcon} aria-hidden="true">{GROUP_ICON[g.id]}</span>
              {g.title}
            </h2>
            <p className={t.groupBlurb}>{g.blurb}</p>
          </div>
          <div className={t.grid}>
            {TEMPLATES.filter((x) => x.group === g.id).map((tpl) => (
              <article key={tpl.id} className={t.card} style={{ ["--tint" as string]: tpl.tint }}>
                <h3 className={t.cardTitle}>{tpl.title}</h3>
                <p className={t.pitch}>{tpl.pitch}</p>
                <div className={t.terms}>
                  <span className={t.term}>
                    <TokenIcon token={tpl.token} size={16} />
                    {Number(tpl.amount).toLocaleString("en-US")} {tpl.token}
                  </span>
                  <span className={t.term}>{spanLabel(tpl.days)}</span>
                  <span className={t.term}>{tpl.cliffDays ? `${spanLabel(tpl.cliffDays)} cliff` : "No cliff"}</span>
                </div>
                <Timeline tpl={tpl} />
                <Link href={`/create?template=${tpl.id}`} className={t.use}>
                  <span className={t.useDot} aria-hidden="true">→</span>
                  Use template
                </Link>
              </article>
            ))}
          </div>
        </section>
      ))}

      <Link href="/create" className={t.custom}>
        <span>
          <b>Something else?</b> Start from a blank form and set your own terms.
        </span>
        <span className={t.useDot} aria-hidden="true">→</span>
      </Link>
    </main>
  );
}
