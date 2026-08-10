import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: 'client',
  plugins: [react()],
  server: {
    port: 5173,
    // In development the Express app owns the data and the short-link redirects,
    // so both /api and /r/* are proxied to it. Production serves the built app
    // from Express directly (one port, 3000).
    proxy: {
      '/api': 'http://localhost:3000',
      '/r': 'http://localhost:3000',
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});