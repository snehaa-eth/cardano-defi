"use client";

import { useEffect, useState } from "react";
import s from "./Docs.module.css";

/** The page's sections, with the one being read marked as you scroll. */
export function Toc({ items }: { items: { id: string; label: string }[] }) {
  const [active, setActive] = useState(items[0]?.id);
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        const seen = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (seen[0]) setActive(seen[0].target.id);
      },
      { rootMargin: "0px 0px -70% 0px" },
    );
    for (const { id } of items) {
      const el = document.getElementById(id);
      if (el) io.observe(el);
    }
    return () => io.disconnect();
  }, [items]);
  return (
    <nav aria-label="On this page" className={s.toc}>
      <span className={s.tocHead}>On this page</span>
      {items.map((i) => (
        <a key={i.id} href={`#${i.id}`} className={s.tocLink} aria-current={i.id === active ? "location" : undefined}>
          {i.label}
        </a>
      ))}
    </nav>
  );
}
