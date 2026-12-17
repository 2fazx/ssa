import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "SSA — Free anime, no ads",
    short_name: "SSA",
    description: "Free, ad-free anime streaming. Simulcasts, watch parties, offline downloads. No paywall, no trackers.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#141519",
    theme_color: "#141519",
    categories: ["entertainment", "video"],
    icons: [
      { src: "/icons/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/icons/icon-maskable.svg", sizes: "any", type: "image/svg+xml", purpose: "maskable" }
    ],
    shortcuts: [
      { name: "Browse", url: "/browse", description: "Browse every title on SSA" },
      { name: "Watchlist", url: "/watchlist", description: "Your saved titles" },
      { name: "Schedule", url: "/schedule", description: "This week's releases" },
      { name: "Downloads", url: "/downloads", description: "Offline episodes" }
    ]
  };
}
