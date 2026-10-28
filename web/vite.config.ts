import { defineConfig } from "vite";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@securecall/shared": path.resolve(__dirname, "../packages/shared/src/index.ts")
    }
  },
  server: {
    port: 5173,
    host: true
  }
});

