import type { Metadata } from "next";
import { Archivo, Martian_Mono } from "next/font/google";
import localFont from "next/font/local";
import type { ReactNode } from "react";
import { BRAND } from "@/lib/brand";
import "./globals.css";

// Variable fonts with the width axis: expanded Archivo for display, semi-condensed Martian Mono for ledger lines.
const archivo = Archivo({ subsets: ["latin"], axes: ["wdth"], variable: "--font-archivo", display: "swap" });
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

export const metadata: Metadata = {
  title: { default: BRAND, template: `%s · ${BRAND}` },
  description: "Per-second token streams on Cardano: payroll, grants and vesting, accrued live and settled on claim.",
  icons: { icon: { url: "/brand/favicon.svg", type: "image/svg+xml" } },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // Light only: the app follows the landing page's look, which has no dark mode.
    <html lang="en" data-theme="light" className={`${archivo.variable} ${archivoArrows.variable} ${martian.variable}`}>
      {/* The landing page (route group (landing)) and the app (route group (app), with its navbar) set their own frame. */}
      <body>{children}</body>
    </html>
  );
}
