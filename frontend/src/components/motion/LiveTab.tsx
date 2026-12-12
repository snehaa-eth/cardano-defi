"use client";

import { useEffect, useRef } from "react";
import { BRAND } from "@/lib/brand";
import { claimSummary } from "@/lib/claim";
import { useNow, useStore } from "@/lib/store";
import { finished, streamed } from "@/lib/stream";
import { formatTicker, tokens } from "./Ticker";

const FAVICON_MS = 5_000;

interface Saved {
  href: string | null;
  sizes: string | null;
  type: string | null;
  added?: boolean;
}
const save = (l: HTMLLinkElement): Saved => ({ href: l.getAttribute("href"), sizes: l.getAttribute("sizes"), type: l.getAttribute("type") });
const put = (l: HTMLLinkElement, name: string, v: string | null) => (v === null ? l.removeAttribute(name) : l.setAttribute(name, v));
function restore(o: Saved, l: HTMLLinkElement) {
  if (o.added) return l.remove();
  put(l, "href", o.href);
  put(l, "sizes", o.sizes);
  put(l, "type", o.type);
}

/** A 32px rounded square, ink, with green water at `pct` % and a little wave on top. */
function faviconUrl(pct: number): string {
  const level = Math.max(0, Math.min(100, pct));
  // Never quite empty: a sliver shows the tab is live even at the very start of a stream.
  const y = (32 - Math.max(3, (level / 100) * 32)).toFixed(1);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">` +
    `<clipPath id="c"><rect width="32" height="32" rx="8"/></clipPath>` +
    `<g clip-path="url(#c)"><rect width="32" height="32" fill="#0f0f0f"/>` +
    `<path d="M0 ${y} Q8 ${+y - 2.5} 16 ${y} T32 ${y} V32 H0Z" fill="#05c92f"/></g></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/**
 * The tab, live. While the connected wallet has streams paying it, the title reads `▲ 13.60 USDM · Hyperfluid`: the
 * largest per-token amount it could withdraw now, from the same maths as /claim, every second. While it has live
 * streams, the favicon is a tiny tank whose water is the share streamed across them (redrawn at most every 5 s).
 * Otherwise both are left alone, and the page's own title and icon come back when this stops applying or unmounts.
 */
export function LiveTab() {
  const { streams, me, ready } = useStore();
  const now = useNow(1000);

  /* ----- title ----- */
  const base = useRef<string | null>(null);
  const written = useRef<string | null>(null);
  let title: string | null = null;
  if (me && ready && now !== null) {
    const sum = claimSummary(streams, me, now);
    if (sum.received.length > 0) {
      const top = sum.totals.reduce<(typeof sum.totals)[number] | null>((a, t) => (a === null || t.gross > a.gross ? t : a), null);
      const token = top?.token ?? sum.received[0]!.token;
      title = `▲ ${formatTicker(tokens(top?.gross ?? 0n), 2)} ${token} · ${BRAND}`;
    }
  }
  useEffect(() => {
    if (title === null) {
      if (base.current !== null && document.title === written.current) document.title = base.current;
      base.current = null;
      written.current = null;
      return;
    }
    // Navigation may have set the page's own title since the last tick: that becomes the one to restore.
    if (document.title !== written.current) base.current = document.title;
    document.title = title;
    written.current = title;
  }, [title]);
  useEffect(
    () => () => {
      if (base.current !== null && document.title === written.current) document.title = base.current;
    },
    [],
  );

  /* ----- favicon ----- */
  const slot = now === null ? null : Math.floor(now / (FAVICON_MS / 1000));
  let level: number | null = null;
  if (me && slot !== null) {
    // Evaluated at the start of the 5 s slot, so the icon can change at most once per slot.
    const at = slot * (FAVICON_MS / 1000);
    const live = streams.filter((x) => !finished(x, at));
    const deposit = live.reduce((t, x) => t + x.deposit, 0n);
    if (live.length > 0 && deposit > 0n) level = Number((live.reduce((t, x) => t + streamed(x, at), 0n) * 100n) / deposit);
  }
  const icon = level;
  const originals = useRef<Map<HTMLLinkElement, Saved> | null>(null);
  useEffect(() => {
    if (icon === null) {
      originals.current?.forEach(restore);
      originals.current = null;
      return;
    }
    const pct = icon;
    if (!originals.current) {
      originals.current = new Map();
      document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]').forEach((l) => originals.current!.set(l, save(l)));
      if (originals.current.size === 0) {
        const l = document.createElement("link");
        l.rel = "icon";
        document.head.appendChild(l);
        originals.current.set(l, { href: null, sizes: null, type: null, added: true });
      }
    }
    const url = faviconUrl(pct);
    originals.current.forEach((_, link) => {
      link.setAttribute("href", url);
      link.removeAttribute("sizes");
      link.setAttribute("type", "image/svg+xml");
    });
  }, [icon]);
  useEffect(
    () => () => {
      originals.current?.forEach(restore);
    },
    [],
  );

  return null;
}
