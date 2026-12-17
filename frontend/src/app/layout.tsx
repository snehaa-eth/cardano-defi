import type { Metadata, Viewport } from "next";
import { Archivo, Martian_Mono, Space_Grotesk } from "next/font/google";
import localFont from "next/font/local";
import type { ReactNode } from "react";
import { BRAND, TAGLINE } from "@/lib/brand";
import "./globals.css";

// Variable fonts with the width axis: expanded Archivo for display, semi-condensed Martian Mono for ledger lines.
const archivo = Archivo({ subsets: ["latin"], axes: ["wdth"], variable: "--font-archivo", display: "swap" });
// The brand face, the wordmark's: Space Grotesk on the landing page and across the app (variable, 300–700).
const spaceGrotesk = Space_Grotesk({ subsets: ["latin"], variable: "--font-space-grotesk", display: "swap" });
const martian = Martian_Mono({ subsets: ["latin"], axes: ["wdth"], variable: "--font-martian", display: "swap" });
// Google serves Archivo without its arrows, so → and ← come from this 1.5 KB cut of the same font (both axes,
// OFL, see fonts/Archivo-OFL.txt). Its unicode-range holds only those two, so it changes no other character.
const archivoArrows = localFont({
  src: "./fonts/archivo-arrows.woff2",
  variable: "--font-archivo-arrows",
  weight: "100 900",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  declarations: [
    { prop: "font-stretch", value: "62% 125%" },
    { prop: "unicode-range", value: "U+2190, U+2192" },
  ],
});

const DESCRIPTION =
  "Per-second stablecoin streams on Cardano for payroll, vesting and grants. Each stream is an NFT: whoever holds it withdraws.";

// The icon, apple-icon, opengraph-image and manifest files next to this layout add their own tags.
export const metadata: Metadata = {
  // Absolute URLs for the share image: SITE_URL, else the domain Vercel gives a deployment, else localhost.
  metadataBase: new URL(
    process.env.SITE_URL ||
      (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000"),
  ),
  title: { default: `${BRAND}: ${TAGLINE}`, template: `%s · ${BRAND}` },
  description: DESCRIPTION,
  applicationName: BRAND,
  keywords: ["Cardano", "token streaming", "payroll", "vesting", "stablecoins", "USDM", "DJED", "iUSD", "CIP-68", "DeFi"],
  category: "finance",
  openGraph: {
    type: "website",
    siteName: BRAND,
    title: `${BRAND}: stream stablecoins by the second on Cardano`,
    description: DESCRIPTION,
    locale: "en_US",
  },
  twitter: {
    card: "summary_large_image",
    title: `${BRAND}: stream stablecoins by the second on Cardano`,
    description: DESCRIPTION,
  },
};

// Light only, so the browser chrome stays white like the pages.
export const viewport: Viewport = { themeColor: "#ffffff", colorScheme: "light" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // Light only: the app follows the landing page's look, which has no dark mode.
    <html lang="en" data-theme="light" className={`${archivo.variable} ${archivoArrows.variable} ${martian.variable} ${spaceGrotesk.variable}`}>
      {/* The landing page (route group (landing)) and the app (route group (app), with its navbar) set their own frame. */}
      <body>{children}</body>
    </html>
  );
}
