"use client";

import type { ReactNode } from "react";
import { WalletModal } from "@/components/modal/WalletModal";
import { StoreProvider } from "@/lib/store";

/** The chain-backed store (streams, wallet, network) and the CIP-30 connect modal. */
export function Providers({ children }: { children: ReactNode }) {
  return (
    <StoreProvider>
      {children}
      <WalletModal />
    </StoreProvider>
  );
}
