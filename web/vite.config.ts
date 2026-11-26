import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // Dev proxy: SPA talks to the Fastify server (docs/03 — one origin, cookie sessions).
    proxy: {
      '/api': 'http://localhost:8123',
      '/mcp': 'http://localhost:8123',
      '/healthz': 'http://localhost:8123',
    },
  },
  build: { outDir: 'dist' },
});
