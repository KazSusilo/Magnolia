// Shared lint rules for the TypeScript packages (apps/web has its own config that adds Next.js rules).
import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/.wrangler/**",
      "**/.next/**",
      "**/.next-e2e/**",
      "**/.next-e2e-preview/**",
      "**/coverage/**",
      "apps/web/**",
      // Third-party skills, vendored unchanged (.claude/skills/README.md).
      ".claude/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
);
