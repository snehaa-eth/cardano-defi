"use client";

import { useCallback, useEffect, useState } from "react";
import { OrgApiError, provenKeys, setActingKey, signIn, signOut, type ProvenKey } from "@/lib/orgClient";
import { useStore } from "@/lib/store";

/** Fired on window when this browser signs in or out of Team Streams. */
const SESSION_EVENT = "hf:org-session";

export type OrgSession = {
  /** The keys this browser has proven (undefined while reading, null when org features are off: no database). */
  keys: ProvenKey[] | null | undefined;
  /** The connected wallet's key, when it is among the proven ones. */
  mine: ProvenKey | null;
  /** Why org features are unavailable, when they are. */
  off: string | null;
  signingIn: boolean;
  error: string | null;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
};

/**
 * The org session: which wallet keys this browser has proven with CIP-30 signData. Orgs, invites and proposals are
 * all behind it, since an admin is a key, not a browser. The connected wallet signs in once; switching wallets adds
 * another key to the same session.
 */
export function useOrgSession(): OrgSession {
  const { wallet, walletTools } = useStore();
  const [keys, setKeys] = useState<ProvenKey[] | null | undefined>(undefined);
  const [off, setOff] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Every copy of this hook (the page, the invite popup, the bell) follows a sign-in or sign-out made in any of them.
  const [epoch, setEpoch] = useState(0);
  useEffect(() => {
    const bump = () => setEpoch((n) => n + 1);
    window.addEventListener(SESSION_EVENT, bump);
    return () => window.removeEventListener(SESSION_EVENT, bump);
  }, []);

  useEffect(() => {
    let live = true;
    provenKeys()
      .then((k) => live && setKeys(k))
      .catch((e: unknown) => {
        if (!live) return;
        if (e instanceof OrgApiError && e.status === 503) {
          setOff(e.message);
          setKeys(null);
        } else setKeys([]);
      });
    return () => {
      live = false;
    };
  }, [epoch]);

  const tools = wallet ? walletTools() : null;
  // With no wallet connected (yet: wallets reconnect after a reload), the session's first key, to look; signing still
  // needs the wallet, which every action checks.
  const mine = tools ? ((keys ?? []).find((k) => k.keyHash === tools.keyHash) ?? null) : ((keys ?? [])[0] ?? null);
  // Act as the connected wallet's key, not whichever key this browser proved first.
  setActingKey(tools?.keyHash ?? null);

  const doSignIn = useCallback(async () => {
    const t = walletTools();
    if (!t) return setError("Connect a wallet first.");
    setError(null);
    setSigningIn(true);
    try {
      setKeys(await signIn(t.address, t.signData));
      window.dispatchEvent(new Event(SESSION_EVENT));
      window.dispatchEvent(new Event("hf:teams"));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSigningIn(false);
    }
  }, [walletTools]);

  const doSignOut = useCallback(async () => {
    await signOut().catch(() => undefined);
    setKeys([]);
    window.dispatchEvent(new Event(SESSION_EVENT));
    window.dispatchEvent(new Event("hf:teams"));
  }, []);

  return { keys, mine, off, signingIn, error, signIn: doSignIn, signOut: doSignOut };
}
