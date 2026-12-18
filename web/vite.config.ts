import { defineConfig } from "vite"
import solid from "@solidjs/vite-plugin"
import tailwind from "@tailwindcss/vite"

export default defineConfig({
  plugins: [solid(), tailwind()],
  server: { proxy: { "/api": "http://127.0.0.1:5088" } }
})
