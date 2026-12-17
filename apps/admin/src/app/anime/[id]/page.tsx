import { AnimeEditor } from "@/components/AnimeEditor";

export default async function AnimeEditPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const numeric = Number.parseInt(id, 10);
  return <AnimeEditor animeId={Number.isFinite(numeric) && numeric > 0 ? numeric : null} />;
}
