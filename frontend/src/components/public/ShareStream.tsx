"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ahead/Button";
import { Modal } from "@/components/modal/Modal";
import { NETWORKS, type Network } from "@/lib/networks";
import { copyText } from "./copy";
import { publicStreamUrl } from "./streamData";
import { QrCode } from "./QrCode";
import s from "./Share.module.css";

/**
 * "Share": the stream's public page, /s/<id>?network=…, which anyone can open without a wallet. Opens a small dialog
 * with the link, Copy, a QR code to scan with a phone, and "Open public page ↗".
 */
export function ShareStream({ id, network, size = "small" }: { id: string; network: Network; size?: "default" | "small" }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button kind="outline" size={size} onClick={() => setOpen(true)} aria-haspopup="dialog">
        Share
      </Button>
      {open && <SharePanel id={id} network={network} onClose={() => setOpen(false)} />}
    </>
  );
}

/** The dialog itself, also usable on its own. */
export function SharePanel({ id, network, onClose }: { id: string; network: Network; onClose: () => void }) {
  const [url, setUrl] = useState("");
  useEffect(() => setUrl(publicStreamUrl(window.location.origin, id, network)), [id, network]);
  return (
    <Modal label={`Public link · ${NETWORKS[network].label}`} title="Share this stream" onClose={onClose}>
      <p className={s.note}>Anyone with the link sees it live, with no wallet and no account. They can watch it but can&apos;t change it.</p>
      {url && (
        <>
          <CopyField value={url} />
          <div className={s.qr}>
            <QrCode value={url} size={220} label="QR code of the public stream link" />
            <span className={s.qrNote}>Scan with a phone camera</span>
          </div>
          <a className={s.open} href={url} target="_blank" rel="noreferrer">
            Open public page <span className="ah-glyph" aria-hidden="true">↗</span>
          </a>
        </>
      )}
    </Modal>
  );
}

/** A read-only link with a Copy button that answers "Copied ✓". */
export function CopyField({ value, label = "Copy" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    if (!(await copyText(value))) return;
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), 1800);
  };
  return (
    <div className={s.field}>
      <input className={`${s.input} hf-hash`} value={value} readOnly aria-label="Public link" onFocus={(e) => e.currentTarget.select()} />
      <button type="button" className={`${s.copy} ${copied ? s.copied : ""}`} onClick={copy} aria-label={copied ? "Link copied" : "Copy link"}>
        <span className={s.idle}>{label}</span>
        <span className={s.done} aria-hidden="true">
          Copied ✓
        </span>
      </button>
    </div>
  );
}
