import type { NextConfig } from "next";
import { PHASE_PRODUCTION_BUILD } from "next/constants";
import { checkBuildEnv } from "./src/lib/buildChecks";

export default function config(phase: string): NextConfig {
  // A real deploy must never carry test-only settings (see buildChecks.ts).
  checkBuildEnv(process.env, phase === PHASE_PRODUCTION_BUILD);
  return {
    // The shared package ships TypeScript source, so Next compiles it.
    transpilePackages: ["@magnolia/shared"],
    // End-to-end tests build into their own folder so they can run alongside `pnpm dev`.
    distDir: process.env.MAGNOLIA_E2E === "1" ? ".next-e2e" : ".next",
    // Keep the dev-mode "N" badge out of test screenshots.
    devIndicators: process.env.MAGNOLIA_E2E === "1" ? false : undefined,
  };
}
