import { defineConfig } from "vitest/config";

/**
 * #85: the repo-wide checks (src/repo/): the workflow, the turbo cache's inputs, which unit tests run where. They
 * read files across the whole repo, so they run on their own (`test:repo`), never cached: a workflow change can
 * never replay an old pass. No coverage (they check files, not this app's code).
 */
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/repo/**/*.test.ts"],
  },
});
