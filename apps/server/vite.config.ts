import { defineConfig } from "vite";

export default defineConfig({
  build: { ssr: "src/main.ts", target: "node22", sourcemap: true },
  // One file with the npm dependencies too, except the libraries for the database and the images, which are native modules.
  // docs/decisions/0009-server-foundation.md and 0017-images.md list what production needs besides it.
  ssr: { noExternal: true, external: ["better-sqlite3", "sharp"] },
});
