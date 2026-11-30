import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Lets a verification build run beside a running `next dev` without both writing to .next.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  serverExternalPackages: ["@prisma/client", "bcryptjs"],
  // Browser hardening for every response. (A strict CSP is left to the reverse proxy: Next's inline scripts need nonces.)
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          // SAMEORIGIN (v1.43): the side panel shows this system's own pages; other sites still cannot frame it.
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          // Camera (QR kiosk) and location (GPS clock-in) are used by this site itself; nothing else may use them.
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(self)" },
        ],
      },
    ];
  },
};

export default nextConfig;
