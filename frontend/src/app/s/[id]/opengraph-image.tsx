import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { resolvePublicStream } from "@/components/public/server";
import { publicStatus } from "@/components/public/status";
import { amt, percent } from "@/lib/format";
import { NETWORKS } from "@/lib/networks";

// The preview card when a stream's public link is shared (WhatsApp, X, Slack): its name, rate and progress.
export const alt = "A live token stream on Hyperfluid";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // No search params here: the stream is looked up on the default network, then the other.
  const [{ network, result }, mark, regular, bold] = await Promise.all([
    resolvePublicStream(decodeURIComponent(id).trim().toLowerCase(), null),
    readFile(join(process.cwd(), "public/brand/mark.svg"), "base64"),
    readFile(join(process.cwd(), "src/app/fonts/SpaceGrotesk-Regular.ttf")),
    readFile(join(process.cwd(), "src/app/fonts/SpaceGrotesk-Bold.ttf")),
  ]);
  const found = result.kind === "found" ? result.data : null;
  const st = found ? publicStatus(found, Date.now() / 1000) : null;
  const pct = found && st ? percent(st.shown, found.stream.deposit) : "0%";
  const frac = found && st && found.stream.deposit > 0n ? Number((st.shown * 1000n) / found.stream.deposit) / 1000 : 0;

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: "64px 80px 96px", background: "#ffffff", color: "#0f0f0f", fontFamily: "Space Grotesk", position: "relative" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`data:image/svg+xml;base64,${mark}`} width={72} height={72} alt="" />
            <div style={{ fontSize: 40, fontWeight: 700, letterSpacing: "-0.03em" }}>Hyperfluid</div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 22px", borderRadius: 999, background: "#C8EBCF", fontSize: 26, fontWeight: 700 }}>
            <svg width="24" height="24" viewBox="0 0 24 24">
              <path d="M4 12.5l5 5L20 6.5" fill="none" stroke="#0f0f0f" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {`Verified on Cardano ${NETWORKS[network].label}`}
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ fontSize: 30, color: "#4b4f4b" }}>{found ? `${st?.label} · ${amt(found.stream.deposit, "headline")} ${found.token}` : "Per-second token streams on Cardano"}</div>
          <div style={{ fontSize: 84, fontWeight: 700, letterSpacing: "-0.045em", lineHeight: 1.02, maxWidth: 1040 }}>{found ? found.name : "A live stream"}</div>
          <div style={{ fontSize: 44, fontWeight: 700, letterSpacing: "-0.03em" }}>
            {found ? `${amt(found.perDay, "headline")} ${found.token} / day` : "Get paid by the second"}
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 26, color: "#4b4f4b" }}>
            <span>Streamed so far</span>
            <span style={{ color: "#0f0f0f", fontWeight: 700 }}>{pct}</span>
          </div>
          <div style={{ display: "flex", height: 28, borderRadius: 999, background: "#eef0ec", overflow: "hidden", border: "3px solid #0f0f0f" }}>
            <div style={{ display: "flex", width: `${Math.max(2, frac * 100)}%`, height: "100%", background: "#05C92F" }} />
          </div>
        </div>

        <svg width="1200" height="64" viewBox="0 0 1200 64" style={{ position: "absolute", left: 0, bottom: 0 }}>
          <path d="M0 26 Q75 8 150 26 T300 26 T450 26 T600 26 T750 26 T900 26 T1050 26 T1200 26 V64 H0Z" fill="#FBE74E" />
          <path d="M0 26 Q75 8 150 26 T300 26 T450 26 T600 26 T750 26 T900 26 T1050 26 T1200 26" fill="none" stroke="#0f0f0f" strokeWidth="4" />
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
