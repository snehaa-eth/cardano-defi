"use client";

import type { ReactNode } from "react";
import { WalletModal } from "@/components/modal/WalletModal";
import { StoreProvider } from "@/lib/store";

/** The mock chain and wallet, and the CIP-30 connect modal. Swap StoreProvider for MeshJS + CIP-30 when the validator lands. */
export function Providers({ children }: { children: ReactNode }) {
  return (
    <StoreProvider>
      {children}
      <WalletModal />
    </StoreProvider>
  );
}
