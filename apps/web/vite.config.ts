import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const server = `127.0.0.1:${process.env.LUCERNA_PORT || 3000}`;

export default defineConfig({
  plugins: [react()],
  server: {
    // The server compares the `Host` and `Origin` headers, so the proxy must not change them.
    proxy: {
      "/api": { target: `http://${server}`, changeOrigin: false },
      "/health": { target: `http://${server}`, changeOrigin: false },
      "/ws": { target: `ws://${server}`, changeOrigin: false, ws: true },
    },
  },
});
