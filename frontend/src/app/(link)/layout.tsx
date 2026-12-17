import type { ReactNode } from "react";
import { LinkFrame } from "@/components/team/LinkFrame";
import { Providers } from "../(app)/providers";

/** Pages people open from a teammate's link: just the logo, the wallet and one thing to do. No sidebar. */
export default function LinkLayout({ children }: { children: ReactNode }) {
  return (
    <Providers>
      <LinkFrame>{children}</LinkFrame>
    </Providers>
  );
}
