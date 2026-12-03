import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The shared package ships TypeScript source, so Next compiles it.
  transpilePackages: ["@magnolia/shared"],
  // End-to-end tests build into their own folder so they can run alongside `pnpm dev`.
  distDir: process.env.MAGNOLIA_E2E === "1" ? ".next-e2e" : ".next",
  // Keep the dev-mode "N" badge out of test screenshots.
  devIndicators: process.env.MAGNOLIA_E2E === "1" ? false : undefined,
};

export default nextConfig;
