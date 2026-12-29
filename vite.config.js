import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // Same port and output folder as Create React App used. The Google OAuth
  // client only accepts registered origins, so do not fall back to another port.
  server: { port: 3000, strictPort: true },
  build: { outDir: "build" },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: "./src/setupTests.js",
  },
});
