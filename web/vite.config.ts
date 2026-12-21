import { defineConfig, loadEnv } from "vite"
import solid from "@solidjs/vite-plugin"
import tailwind from "@tailwindcss/vite"

// Local development endpoints. The API port must match the backend launch profile in
// server/Properties/launchSettings.json so the /api proxy always reaches the backend.
// Set MINGO_API_URL (shell or web/.env) when the backend runs on another port,
// e.g. http://127.0.0.1:5090.
const apiPort = 5088
const webPort = 5173

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "")
  const apiOrigin = env.MINGO_API_URL ?? `http://127.0.0.1:${apiPort}`

  return {
    plugins: [solid(), tailwind()],
    server: {
      host: "127.0.0.1",
      port: webPort,
      strictPort: true,
      // Keep the browser Host header so the backend sees the dev server origin
      // (http://127.0.0.1:5173). Vite rewrites Host to the API origin when the
      // proxy target is a plain string, which makes the backend reject every
      // write request with 403 invalid_origin.
      proxy: { "/api": { target: apiOrigin, changeOrigin: false } }
    }
  }
})
