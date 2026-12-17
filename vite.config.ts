import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    host: "0.0.0.0",
    port: 8080,
    allowedHosts: [(globalThis as any).process?.env?.RAILWAY_PUBLIC_DOMAIN].filter(Boolean) as string[],
  },
});
