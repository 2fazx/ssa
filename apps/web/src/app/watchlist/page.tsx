import type { Metadata } from "next";
import { WatchlistClient } from "@/components/WatchlistClient";

export const metadata: Metadata = {
  title: "Watchlist",
  description: "Your SSA watchlist — track what you're watching, planned, completed, on hold or dropped."
};

export default function WatchlistPage() {
  return <WatchlistClient />;
}
