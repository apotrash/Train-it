import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  root: import.meta.dirname,
  plugins: [react()],
  worker: { format: "es" },
  build: { target: "safari17", emptyOutDir: true, chunkSizeWarningLimit: 1200 },
  server: { port: 4410, strictPort: true },
  clearScreen: false,
});
