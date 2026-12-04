/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // In development, send /api requests to the Express server so the browser
    // sees one origin and we avoid CORS setup.
    proxy: {
      '/api': 'http://localhost:4000',
      // Socket.IO's live connection. `ws: true` lets WebSocket upgrades through.
      '/socket.io': { target: 'http://localhost:4000', ws: true },
    },
  },
  test: {
    environment: 'jsdom',
  },
});
