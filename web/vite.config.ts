import { defineConfig, loadEnv } from "vite";
import path from "node:path";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const serverUrl = env.VITE_SERVER_URL || "http://127.0.0.1:3000";
  const wsTarget = serverUrl.replace(/^http(s?):/, "ws$1:");

  return {
    resolve: {
      alias: {
        "@securecall/client-core": path.resolve(__dirname, "../packages/client-core/src/index.ts"),
        "@securecall/shared": path.resolve(__dirname, "../packages/shared/src/index.ts")
      }
    },
    server: {
      port: 5173,
      host: true,
      proxy: {
        "/api": {
          target: serverUrl,
          changeOrigin: true
        },
        "/ws": {
          target: wsTarget,
          ws: true,
          changeOrigin: true
        }
      }
    }
  };
});
