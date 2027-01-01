import { defineConfig } from "vite";

export default defineConfig({
  build: { ssr: "src/main.ts", target: "node22", sourcemap: true },
  // One file with the npm dependencies too, except the database library, which is a native module.
  // docs/decisions/0009-server-foundation.md lists what production needs besides it.
  ssr: { noExternal: true, external: ["better-sqlite3"] },
});
