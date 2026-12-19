"use client";

import type { ReactNode } from "react";
import { WalletModal } from "@/components/modal/WalletModal";
import { Celebrate } from "@/components/motion/Celebrate";
import { LiveTab } from "@/components/motion/LiveTab";
import { InvitePopup } from "@/components/orgs/InvitePopup";
import { StoreProvider } from "@/lib/store";

/**
 * The chain-backed store (streams, wallet, network), the CIP-30 connect modal, the live tab title and favicon, and the
 * full-screen "Stream live" moment that plays on `hf:streams-created`.
 */
export function Providers({ children }: { children: ReactNode }) {
  return (
    <StoreProvider>
      {children}
      <WalletModal />
      <LiveTab />
      <Celebrate />
      <InvitePopup />
    </StoreProvider>
  );
}
