// Plain ESM config (not .ts): the production container installs only runtime
// dependencies, so `next start` must not need TypeScript to load this file.
const apiUrl = process.env.API_URL ?? "http://localhost:4000";

/** @type {import("next").NextConfig} */
const config = {
  reactStrictMode: true,
  poweredByHeader: false,
  // `next start` is the runtime in every environment (local and container);
  // Next refuses to start a `standalone` build with `next start`.
  transpilePackages: ["@ssa/ui", "@ssa/shared", "@ssa/providers"],
  experimental: {
    optimizePackageImports: ["@ssa/ui", "@ssa/shared"]
  },
  images: {
    remotePatterns: [
      { protocol: "http", hostname: "localhost" },
      { protocol: "https", hostname: "**" }
    ]
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "X-DNS-Prefetch-Control", value: "off" },
          {
            // Global baseline CSP. Next.js injects inline hydration scripts, so
            // script-src keeps 'unsafe-inline' until a nonce-based middleware
            // is in place; the watch route below repeats it for the ad-free guarantee.
            key: "Content-Security-Policy",
            value: [
              "default-src 'self'",
              "script-src 'self' 'unsafe-inline'",
              "style-src 'self' 'unsafe-inline'",
              "img-src 'self' data: blob: https:",
              "media-src 'self' blob: https:",
              "connect-src 'self' https:",
              "font-src 'self' data:",
              "frame-src 'self'",
              "frame-ancestors 'self'",
              "object-src 'none'",
              "base-uri 'self'",
              "form-action 'self'"
            ].join("; ")
          }
        ]
      },
      {
        // Ad-free guarantee on the watch route: no third-party scripts, frames or beacons.
        // 'unsafe-inline' stays for Next's hydration bootstrap; third-party origins are still excluded.
        source: "/watch/:path*",
        headers: [
          {
            key: "Content-Security-Policy",
            value: [
              "default-src 'self'",
              "script-src 'self' 'unsafe-inline'",
              "style-src 'self' 'unsafe-inline'",
              "img-src 'self' data: blob: https:",
              "media-src 'self' blob: https:",
              "connect-src 'self' https:",
              "font-src 'self' data:",
              "frame-src 'self'",
              "frame-ancestors 'self'",
              "object-src 'none'",
              "base-uri 'self'",
              "form-action 'self'"
            ].join("; ")
          }
        ]
      }
    ];
  },
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${apiUrl}/api/:path*` }];
  }
};

export default config;
