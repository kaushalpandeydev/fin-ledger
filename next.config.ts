import type { NextConfig } from "next";

const isPwaMode = process.env.NEXT_PUBLIC_APP_MODE === "pwa";
const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";

const nextConfig: NextConfig = {
  output: isPwaMode ? "export" : "standalone",
  ...(isPwaMode ? { images: { unoptimized: true }, pageExtensions: ["tsx", "jsx"] } : {}),
  ...(basePath ? { basePath } : {}),
  serverExternalPackages: ["better-sqlite3", "@node-rs/argon2"],
  ...(!isPwaMode
    ? {
        async headers() {
          return [
            {
              source: "/(.*)",
              headers: [
                { key: "X-Content-Type-Options", value: "nosniff" },
                { key: "X-Frame-Options", value: "DENY" },
                { key: "Referrer-Policy", value: "no-referrer" },
                { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
                {
                  key: "Content-Security-Policy",
                  value:
                    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
                },
              ],
            },
            {
              source: "/api/(.*)",
              headers: [
                { key: "Cache-Control", value: "no-store, no-cache, must-revalidate, max-age=0" },
                { key: "Pragma", value: "no-cache" },
              ],
            },
          ];
        },
      }
    : {}),
};

export default nextConfig;
