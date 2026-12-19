"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { markNotificationsRead, notifications, type TeamNotification } from "@/lib/orgClient";
import { useStore } from "@/lib/store";
import o from "./Orgs.module.css";

const ago = (iso: string) => {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86_400)} d ago`;
};

/** A mark per kind of notification, and what tapping it does. */
const GLYPH: Record<string, string> = { invite: "+", sign: "✎", sent: "✓", moved: "→" };
const GO: Record<string, string> = { invite: "Join", sign: "Approve", sent: "See it", moved: "Open the new team" };

/**
 * The bell in the top bar: the connected wallet's saved notifications (invites, signatures asked for, payments sent,
 * teams moved). Shown once that wallet has signed in to Team Streams; empty and silent otherwise.
 */
export function NotificationBell() {
  const { me, network } = useStore();
  const router = useRouter();
  const pathname = usePathname();
  const [list, setList] = useState<TeamNotification[]>([]);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!me || network === "mainnet") return setList([]);
    let live = true;
    const read = () => notifications(network).then((x) => live && setList(x), () => live && setList([]));
    void read();
    const t = setInterval(read, 45_000);
    window.addEventListener("hf:teams", read);
    return () => {
      live = false;
      clearInterval(t);
      window.removeEventListener("hf:teams", read);
    };
  }, [me, network, pathname]);

  // Close on a click outside, or Escape.
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  if (!me || list.length === 0) return null;
  const unread = list.filter((n) => !n.read).length;
  const go = (n: TeamNotification) => {
    setOpen(false);
    setList((l) => l.map((x) => (x.id === n.id ? { ...x, read: true } : x)));
    void markNotificationsRead([n.id]).catch(() => undefined);
    router.push(n.kind === "invite" ? "/teams" : n.proposalId ? `/teams/${n.orgId}?p=${encodeURIComponent(n.proposalId)}` : `/teams/${n.orgId}`);
  };

  return (
    <div className={o.bellWrap} ref={box}>
      <button type="button" className={o.bell} aria-expanded={open} aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} onClick={() => setOpen((x) => !x)}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8" />
          <path d="M10.3 21a1.9 1.9 0 0 0 3.4 0" />
        </svg>
        {unread > 0 && (
          <span key={unread} className={o.bellCount}>
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div className={o.bellMenu} role="dialog" aria-label="Notifications">
          <div className={o.bellHead}>
            <b>Notifications</b>
            {unread > 0 && (
              <button
                type="button"
                className={o.bellMark}
                onClick={() => {
                  setList((l) => l.map((x) => ({ ...x, read: true })));
                  void markNotificationsRead("all").catch(() => undefined);
                }}
              >
                Mark all read
              </button>
            )}
          </div>
          <ul className={o.bellList}>
            {list.map((n) => (
              <li key={n.id}>
                <button type="button" className={o.bellItem} data-unread={!n.read || undefined} onClick={() => go(n)}>
                  <span className={o.bellGlyph} data-kind={n.kind} aria-hidden="true">
                    {GLYPH[n.kind] ?? "•"}
                  </span>
                  <span className={o.bellBody}>
                    <span>{n.text}</span>
                    <span className={o.bellMeta}>
                      {ago(n.createdAt)} · <b>{GO[n.kind] ?? "Open"} →</b>
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
