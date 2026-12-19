"use client";

import { useEffect, useState } from "react";
import { highlight } from "./highlight";
import s from "./Docs.module.css";

/** A dark code panel: an optional file name or label, the highlighted code, and a copy button that copies it exactly. */
export function CodeBlock({ code, lang = "ts", title }: { code: string; lang?: "ts" | "sh"; title?: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(t);
  }, [copied]);
  const text = code.trim();
  // Shell samples show a "$ " prompt; the copied text leaves it out.
  const copyText = lang === "sh" ? text.replace(/^\$ /gm, "") : text;
  return (
    <figure className={s.code}>
      <figcaption className={s.codeBar}>
        <span className={s.codeTitle}>{title ?? (lang === "sh" ? "Terminal" : "TypeScript")}</span>
        <button
          type="button"
          className={s.codeCopy}
          aria-label={copied ? "Copied" : "Copy code"}
          onClick={() => navigator.clipboard?.writeText(copyText).then(() => setCopied(true), () => {})}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </figcaption>
      <pre className={s.codeBody}>
        <code>
          {highlight(text, lang).map((t, i) => (t.kind ? <span key={i} className={s[t.kind]}>{t.text}</span> : t.text))}
        </code>
      </pre>
    </figure>
  );
}
