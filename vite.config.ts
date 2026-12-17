import { defineConfig } from "vite-plus";

// Workspace-wide lint and format settings; apps/web/vite.config.ts holds the web app's Vite config.
export default defineConfig({
  fmt: {
    printWidth: 110,
    ignorePatterns: ["docs/**", "**/drizzle/**", "**/routeTree.gen.ts", "**/dist/**"],
  },
  lint: {
    plugins: ["typescript", "unicorn", "oxc", "import"],
    options: { typeAware: true, typeCheck: true },
    ignorePatterns: ["**/routeTree.gen.ts", "**/drizzle/**", "**/dist/**"],
    overrides: [{ files: ["apps/web/**"], plugins: ["react", "jsx-a11y"] }],
  },
});
