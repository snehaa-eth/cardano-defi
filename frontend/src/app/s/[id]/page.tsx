import type { Metadata } from "next";
import { Suspense } from "react";
import { PublicSkeleton, PublicStreamView } from "@/components/public/PublicStreamView";
import { publicStreamPath } from "@/components/public/streamData";
import { resolvePublicStream } from "@/components/public/server";
import { publicStatus } from "@/components/public/status";
import { amt, percent } from "@/lib/format";
import { DEFAULT_NETWORK, isNetwork, NETWORKS, type Network } from "@/lib/networks";

/**
 * /s/<stream id>?network=preview|preprod: a stream's public page. Outside the (app) group, so no sidebar, no wallet,
 * no store: anyone who opens the link (often by scanning a QR code on a phone) sees the stream live, read from the
 * chain. View only.
 */

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ [key: string]: string | string[] | undefined }> };

const args = async ({ params, searchParams }: Props): Promise<{ id: string; requested: Network | null }> => {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  return { id: decodeURIComponent(id).trim().toLowerCase(), requested: isNetwork(sp.network) ? sp.network : null };
};

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { id, requested } = await args(props);
  const { network, result } = await resolvePublicStream(id, requested);
  const canonical = publicStreamPath(id, network);
  if (result.kind !== "found") {
    return {
      title: result.kind === "missing" ? "No stream found" : "Stream",
      description: "A per-second token stream on Cardano, live on Hyperfluid.",
      robots: { index: false },
      alternates: { canonical },
    };
  }
  const p = result.data;
  const s = p.stream;
  const rate = `${amt(p.perDay, "headline")} ${s.token}/day`;
  const st = publicStatus(p, Date.now() / 1000);
  const title = `${p.name} · ${rate}`;
  const description = `${st.label} on Cardano ${NETWORKS[network].label}: ${percent(st.shown, s.deposit)} of ${amt(s.deposit, "headline")} ${s.token} streamed so far. Watch it tick live, no wallet needed.`;
  return {
    title,
    description,
    alternates: { canonical },
    openGraph: { type: "website", siteName: "Hyperfluid", title: `${title} · Hyperfluid`, description, url: canonical },
    twitter: { card: "summary_large_image", title: `${title} · Hyperfluid`, description },
  };
}

export default async function Page(props: Props) {
  const { id, requested } = await args(props);
  return (
    <Suspense fallback={<PublicSkeleton network={requested ?? DEFAULT_NETWORK} />}>
      <Loaded id={id} requested={requested} />
    </Suspense>
  );
}

async function Loaded({ id, requested }: { id: string; requested: Network | null }) {
  const { network, result, script, elsewhere } = await resolvePublicStream(id, requested);
  return (
    <PublicStreamView
      key={`${network}:${id}`}
      id={id}
      network={network}
      initial={result}
      policyId={script?.hash ?? null}
      scriptAddress={script?.address ?? null}
      elsewhere={elsewhere}
      serverNow={Date.now() / 1000}
    />
  );
}
