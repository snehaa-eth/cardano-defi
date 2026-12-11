import { NftView } from "@/components/nft/NftView";

/** Screen 7: the Stream NFT. */
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <NftView id={decodeURIComponent(id)} />;
}
