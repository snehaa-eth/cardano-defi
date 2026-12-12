import type { MetadataRoute } from "next";
import { BRAND } from "@/lib/brand";

// Lets the app be installed to a home screen, with the brand's name, colours and mark.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${BRAND}: token streams on Cardano`,
    short_name: BRAND,
    description: "Per-second stablecoin streams on Cardano for payroll, vesting and grants.",
    start_url: "/dashboard",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
      { src: "/apple-icon", sizes: "180x180", type: "image/png" },
    ],
  };
}
