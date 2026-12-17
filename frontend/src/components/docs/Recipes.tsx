"use client";

import { useId, useState } from "react";
import { CodeBlock } from "./CodeBlock";
import s from "./Docs.module.css";

export type Recipe = { id: string; label: string; intro: string; code: string };

/** The common tasks as tabs: one sample on screen at a time, each with a line on what it does. */
export function Recipes({ recipes }: { recipes: Recipe[] }) {
  const [active, setActive] = useState(recipes[0]?.id);
  const base = useId();
  const current = recipes.find((r) => r.id === active) ?? recipes[0];
  if (!current) return null;
  return (
    <div className={s.recipes}>
      <div role="tablist" aria-label="Recipes" className={s.tabs}>
        {recipes.map((r) => (
          <button
            key={r.id}
            type="button"
            role="tab"
            id={`${base}-tab-${r.id}`}
            aria-selected={r.id === current.id}
            aria-controls={`${base}-panel`}
            className={s.tab}
            onClick={() => setActive(r.id)}
          >
            {r.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${base}-panel`} aria-labelledby={`${base}-tab-${current.id}`} className={s.tabPanel}>
        <p className={s.lead}>{current.intro}</p>
        <CodeBlock code={current.code} title={`${current.label}.ts`} />
      </div>
    </div>
  );
}
