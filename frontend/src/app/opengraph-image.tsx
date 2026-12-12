import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { BRAND } from "@/lib/brand";

// The image shown when a link to the site is shared: the logo lockup, the promise, and the four stablecoins.
export const alt = `${BRAND}: stream stablecoins by the second on Cardano`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image() {
  // The lockup's wordmark is outlines, so the image needs no font file to match the brand.
  const logo = await readFile(join(process.cwd(), "public/brand/logo.svg"), "base64");
  // The brand face for the text, as TTF (the renderer takes no woff2). OFL, see fonts/SpaceGrotesk-OFL.txt.
  const [regular, bold] = await Promise.all(
    ["Regular", "Bold"].map((w) => readFile(join(process.cwd(), `src/app/fonts/SpaceGrotesk-${w}.ttf`))),
  );
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "72px 80px",
          background: "#ffffff",
          color: "#0f0f0f",
          fontFamily: "Space Grotesk",
          position: "relative",
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`data:image/svg+xml;base64,${logo}`} width={549} height={120} alt="" />
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ fontSize: 76, fontWeight: 700, letterSpacing: "-0.03em", lineHeight: 1.05 }}>
            Get paid by the second.
          </div>
          <div style={{ fontSize: 34, color: "#4b4f4b" }}>
            Stablecoin streams on Cardano. Each stream is an NFT.
          </div>
        </div>
        <div style={{ display: "flex", gap: 14 }}>
          {[
            ["USDM", "#9DC4F5"],
            ["USDCx", "#FBE74E"],
            ["DJED", "#05C92F"],
            ["iUSD", "#FFCADC"],
          ].map(([name, bg]) => (
            <div
              key={name}
              style={{
                display: "flex",
                padding: "10px 24px",
                borderRadius: 999,
                background: bg,
                border: "3px solid #0f0f0f",
                fontSize: 26,
                fontWeight: 700,
              }}
            >
              {name}
            </div>
          ))}
        </div>
        {/* The landing's green wave along the bottom edge. */}
        <svg
          width="1200"
          height="70"
          viewBox="0 0 1200 70"
          style={{ position: "absolute", left: 0, bottom: 0 }}
        >
          <path d="M0 30 Q75 10 150 30 T300 30 T450 30 T600 30 T750 30 T900 30 T1050 30 T1200 30 V70 H0Z" fill="#05C92F" />
          <path d="M0 30 Q75 10 150 30 T300 30 T450 30 T600 30 T750 30 T900 30 T1050 30 T1200 30" fill="none" stroke="#0f0f0f" strokeWidth="4" />
        </svg>
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: "Space Grotesk", data: regular, weight: 400, style: "normal" },
        { name: "Space Grotesk", data: bold, weight: 700, style: "normal" },
      ],
    },
  );
}
