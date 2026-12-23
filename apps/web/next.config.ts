import { writeFileSync } from "node:fs";
import type { NextConfig } from "next";
import { PHASE_PRODUCTION_BUILD } from "next/constants";
import { checkBuildEnv } from "./src/lib/buildChecks";
import { securityHeaders } from "./src/lib/securityHeaders";
import { TURNSTILE_SCRIPT_URL } from "./src/lib/config";

export default function config(phase: string): NextConfig {
  const build = phase === PHASE_PRODUCTION_BUILD;
  // A real deploy must never carry test-only settings (see buildChecks.ts).
  checkBuildEnv(process.env, build);
  if (build) {
    // #44 P3: the security headers Cloudflare sends with every page (public/ is copied into the built site).
    writeFileSync(
      "public/_headers",
      securityHeaders({
        realtimeUrl: process.env.NEXT_PUBLIC_REALTIME_URL || "http://127.0.0.1:8787",
        turnstileScriptUrl: process.env.NEXT_PUBLIC_TURNSTILE_SCRIPT_URL || TURNSTILE_SCRIPT_URL,
        statsHost: process.env.NEXT_PUBLIC_POSTHOG_HOST,
      }),
    );
  }
  // #80 (review): a real build inlines Doodle's test-only settings empty, so the bundler drops their code (e2e.ts).
  // The browser tests' own build (MAGNOLIA_E2E=1) keeps its values; checkBuildEnv above still refuses them here.
  const realBuild = build && process.env.MAGNOLIA_E2E !== "1";
  return {
    ...(realBuild ? { env: { NEXT_PUBLIC_E2E_SIGNALS: "", NEXT_PUBLIC_E2E_STUN_URL: "" } } : {}),
    // #44 P1: the website is plain files (no server per visit); Cloudflare serves them (see wrangler.jsonc).
    ...(build ? { output: "export" as const } : {}),
    // The shared package ships TypeScript source, so Next compiles it.
    transpilePackages: ["@magnolia/shared"],
    // End-to-end tests export into their own folder. (Next's build cache still lives in .next, so don't run the
    // browser tests while `pnpm dev` is running: #44 review.)
    // A real build writes the site to out/ (what wrangler.jsonc serves); the static export puts it in distDir.
    // (#80: a second test build, with Doodle's preview switch on, goes in its own folder, as #71's did.)
    distDir:
      process.env.MAGNOLIA_E2E === "1"
        ? (process.env.E2E_DIST_DIR ?? ".next-e2e")
        : build
          ? "out"
          : ".next",
    // Keep the dev-mode "N" badge out of test screenshots.
    devIndicators: process.env.MAGNOLIA_E2E === "1" ? false : undefined,
    // In development, room links work as on Cloudflare (public/_redirects does it there).
    ...(build
      ? {}
      : {
          async rewrites() {
            return [{ source: "/room/:code", destination: "/room" }];
          },
          async redirects() {
            return [{ source: "/photobooth/:code", destination: "/room/:code", permanent: true }];
          },
        }),
  };
}
