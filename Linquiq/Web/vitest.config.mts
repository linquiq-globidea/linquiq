import { configDefaults, coverageConfigDefaults, defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  esbuild: {
    jsx: "automatic",
  },
  test: {
    coverage: {
      provider: "v8",
      reporter: ["text", "html", "json-summary"],
      include: ["src/**/*.{ts,tsx,js,jsx}"],
      exclude: [
        ...coverageConfigDefaults.exclude,
        "**/*.test.*",
        "**/*.spec.*",
        "**/*.d.ts",
        ".next/**",
        "e2e/**",
        "src/app/layout.tsx",
        "src/app/privacy/**",
        "src/app/terms/**",
      ],
    },
    pool: "threads",
    exclude: [...configDefaults.exclude, "e2e/**"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});