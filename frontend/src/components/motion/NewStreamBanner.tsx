"use client";

import { useParams, usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { publicStreamUrl } from "@/components/public/streamData";
import { shortHash } from "@/lib/format";
import { txUrl } from "@/lib/networks";
import { useStore } from "@/lib/store";
import s from "./NewStreamBanner.module.css";

/**
 * On a stream's page opened with ?new=1 (right after create): "Stream live · NFT minted · tx ↗ · Copy claim link".
 * The claim link is this site's absolute /claim: the recipient opens it, connects the wallet holding the NFT and
 * withdraws. "Share public link" copies the stream's public page, /s/<id>?network=…, which anyone can open without a
 * wallet. Dismissing drops ?new=1 from the URL. Uses useSearchParams: render it inside <Suspense>.
 */
export function NewStreamBanner({ txHash }: { txHash?: string }) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { network } = useStore();
  const [hidden, setHidden] = useState(false);
  const routeParams = useParams<{ id?: string }>();
  const streamId = typeof routeParams?.id === "string" ? decodeURIComponent(routeParams.id) : null;
  const [copied, setCopied] = useState<"claim" | "public" | null>(null);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);

  if (hidden || params.get("new") !== "1") return null;

  const copy = async (which: "claim" | "public") => {
    const link = which === "public" && streamId ? publicStreamUrl(window.location.origin, streamId, network) : `${window.location.origin}/claim`;
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      // Clipboard blocked: fall back to a hidden field and the legacy copy command.
      const ta = document.createElement("textarea");
      ta.value = link;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCopied(which);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(null), 1800);
  };

  const dismiss = () => {
    setHidden(true);
    const rest = new URLSearchParams(params.toString());
    rest.delete("new");
    const q = rest.toString();
    router.replace(q ? `${pathname}?${q}` : pathname, { scroll: false });
  };

  return (
    <div className={s.banner} role="status">
      <span className={s.text}>
        <span className={s.dot} aria-hidden="true" />
        Stream started
        <span className={s.sep} aria-hidden="true">·</span>
        NFT minted
        {txHash && (
          <>
            <span className={s.sep} aria-hidden="true">·</span>
            <a className={s.tx} href={txUrl(network, txHash)} target="_blank" rel="noreferrer" aria-label={`Transaction ${shortHash(txHash)} on the explorer`}>
              tx ↗
            </a>
          </>
        )}
      </span>
      <span className={s.actions}>
        {streamId && (
          <button
            type="button"
            className={`${s.copy} ${s.share} ${copied === "public" ? s.copied : ""}`}
            onClick={() => copy("public")}
            aria-label={copied === "public" ? "Public link copied" : "Copy the stream's public link (no wallet needed to view)"}
          >
            <span className={s.idle}>Share public link</span>
            <span className={s.done} aria-hidden="true">
              Copied ✓
            </span>
          </button>
        )}
        <button type="button" className={`${s.copy} ${copied === "claim" ? s.copied : ""}`} onClick={() => copy("claim")} aria-label={copied === "claim" ? "Link copied" : "Copy a link for the recipient to withdraw"}>
          <span className={s.idle}>Copy link for recipient</span>
          <span className={s.done} aria-hidden="true">
            Copied ✓
          </span>
        </button>
        <button type="button" className={s.close} onClick={dismiss} aria-label="Dismiss">
          ×
        </button>
      </span>
    </div>
  );
}
