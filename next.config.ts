import { execFileSync } from "node:child_process";
import type { NextConfig } from "next";

const config: NextConfig = {
  poweredByHeader: false,
  env: {
    STUDIO_BUILD_REVISION: (() => {
      try {
        return execFileSync("git", ["rev-parse", "HEAD"], {
          encoding: "utf8",
        }).trim();
      } catch {
        return "";
      }
    })(),
    STUDIO_BUILD_TIME: new Date().toISOString(),
    STUDIO_BUILD_DIRTY: (() => {
      try {
        return String(
          Boolean(
            execFileSync("git", ["status", "--porcelain"], {
              encoding: "utf8",
            }).trim(),
          ),
        );
      } catch {
        return "unknown";
      }
    })(),
  },
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  outputFileTracingExcludes: {
    "/*": [
      "./.local/**/*",
      "./private/**/*",
      "./artifacts/**/*",
      "./.dev.vars*",
    ],
    "next-server": [
      "./.local/**/*",
      "./private/**/*",
      "./artifacts/**/*",
      "./.dev.vars*",
    ],
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
    ];
  },
};
export default config;
