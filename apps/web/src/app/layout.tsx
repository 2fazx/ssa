import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@ssa/ui/tokens.css";
import "@ssa/ui/styles.css";
import "./globals.css";
import { Providers } from "@/components/Providers";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"),
  title: {
    default: "SSA — Free anime, no ads",
    template: "%s | SSA"
  },
  description:
    "SSA is free, ad-free anime streaming. Simulcasts, full seasons, watch parties, offline downloads. No paywall, no trackers.",
  applicationName: "SSA",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: "/favicon.svg",
    apple: "/icons/icon.svg"
  },
  openGraph: {
    title: "SSA — Free anime, no ads",
    description: "Simulcasts, full seasons, watch parties and offline downloads. Free. No ads. No paywall.",
    siteName: "SSA",
    type: "website"
  },
  robots: { index: true, follow: true }
};

export const viewport: Viewport = {
  themeColor: "#141519",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  colorScheme: "dark light"
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <body>
        <Providers>
          <Header />
          <main id="main" className="ssa-main" tabIndex={-1}>
            {children}
          </main>
          <Footer />
        </Providers>
      </body>
    </html>
  );
}
