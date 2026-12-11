import { existsSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    {
      // Next's build turns an imported image file into its address and its width and height in pixels
      // (`next/image-types/global`); Vite gives a test the bare address. This gives a test the build's
      // shape, so a component is handed what the app hands it. The size is a stand-in, not the file's:
      // the real one is on the page a real build serves, where e2e/csa.spec.ts holds each drawn photo
      // to the proportions of the width and height on its element. A file that is not there fails the import,
      // as it fails the build; an import with a query (`?url`, `?raw`) is left to Vite.
      name: "imported-image",
      enforce: "pre" as const,
      load(id: string) {
        if (!/\.(avif|jpe?g|png|webp)$/.test(id)) return null;
        if (!existsSync(id)) throw new Error(`No image file at ${id}`);
        return `export default ${JSON.stringify({ src: `/photos/${basename(id)}`, width: 4, height: 3 })};`;
      },
    },
  ],
  resolve: {
    alias: {
      // Mirrors tsconfig.json's `paths` (`@core/* → ./src/*`), so a test can import an app/ module
      // that reaches the core.
      "@core": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    // Root `*.test.ts` covers the configs' own tests (playwright.config.test.ts, next.config.test.ts).
    // Nothing under e2e/: those are Playwright's (issue 31, AC9).
    include: [
      "*.test.ts",
      "src/**/*.test.ts",
      "app/**/*.test.ts",
      "components/**/*.test.ts",
      "db/**/*.test.ts",
      "scripts/**/*.test.mjs",
    ],
  },
});
