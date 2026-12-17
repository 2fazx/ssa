import type { Metadata } from "next";
import { DownloadsClient } from "@/components/DownloadsClient";

export const metadata: Metadata = {
  title: "Downloads",
  description: "Episodes saved for offline viewing on SSA, stored locally in your browser."
};

export default function DownloadsPage() {
  return <DownloadsClient />;
}
