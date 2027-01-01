import react from "@vitejs/plugin-react";
import path from "node:path";
import { defineConfig } from "vite";

const root = path.resolve(import.meta.dirname, "src/preview");

/** The public preview. The choices are explained in docs/decisions/0014-public-preview.md. */
export default defineConfig({
  root,
  base: "/Lucerna/",
  publicDir: false,
  plugins: [react()],
  build: {
    outDir: path.resolve(import.meta.dirname, "dist-preview"),
    emptyOutDir: true,
    license: { fileName: "licenses.md" },
    rolldownOptions: {
      // One file for each address.
      input: ["index.html", "map/index.html", "demo/index.html"].map((file) =>
        path.join(root, file),
      ),
    },
  },
});
