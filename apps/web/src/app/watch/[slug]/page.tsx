import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { AnimeDetailDTO, AudioMode, StreamResponseDTO } from "@ssa/shared";
import { serverClient, safe } from "@/lib/api";
import { WatchClient } from "@/components/WatchClient";

export const dynamic = "force-dynamic";

interface WatchPageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ ep?: string; audio?: string }>;
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const client = await serverClient();
  const anime = await safe(() => client.animeBySlug(slug));
  if (!anime) return { title: "Watch" };
  return {
    title: `Watch ${anime.title}`,
    description: `Stream ${anime.title} free on SSA — no ads, no paywall.`
  };
}

export default async function WatchPage({ params, searchParams }: WatchPageProps) {
  const { slug } = await params;
  const query = await searchParams;
  const client = await serverClient();
  const anime = await safe(() => client.animeBySlug(slug));
  if (!anime) notFound();
  const detail: AnimeDetailDTO = anime;

  const flat = detail.seasons
    .slice()
    .sort((a, b) => a.number - b.number)
    .flatMap((season) => season.episodes.slice().sort((a, b) => a.number - b.number));
  if (flat.length === 0) notFound();

  const requestedId = Number.parseInt(query.ep ?? "", 10);
  let selected = Number.isInteger(requestedId) ? flat.find((episode) => episode.id === requestedId) : undefined;
  if (!selected) {
    // No explicit episode: pick up the first unfinished one, else the first.
    selected = flat.find((episode) => episode.progress && !episode.progress.completed) ?? flat[0];
  }
  const episode = selected ?? flat[0]!;

  const hasDub = detail.audioModes.includes("DUB");
  const requestedAudio: AudioMode = query.audio === "SUB" ? "SUB" : query.audio === "DUB" ? "DUB" : episode.audioMode === "DUB" ? "DUB" : "SUB";

  // Resolve the stream on the server so the player paints without a cold API round-trip.
  // The client silently upgrades to a stored dub preference if one is set.
  const initialStream: StreamResponseDTO | null =
    (await safe(() => client.stream(episode.id, { audio: hasDub ? requestedAudio : "SUB" }))) ?? null;

  return <WatchClient anime={detail} episodeId={episode.id} initialStream={initialStream} initialAudio={requestedAudio} />;
}
