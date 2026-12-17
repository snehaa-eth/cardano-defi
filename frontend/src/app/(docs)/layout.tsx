import type { ReactNode } from "react";
import { DocsFooter, DocsHeader } from "@/components/docs/DocsChrome";
import { StoreProvider } from "@/lib/store";

/**
 * The developer docs' own frame: a slim header (brand, network switch, home and app links) and footer, outside the
 * app's sidebar and topbar. The store is here only so the live deployment panel can read the chain.
 */
export default function DocsLayout({ children }: { children: ReactNode }) {
  return (
    <StoreProvider>
      <DocsHeader />
      {children}
      <DocsFooter />
    </StoreProvider>
  );
}
