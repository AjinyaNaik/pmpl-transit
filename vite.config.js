import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // MapLibre's worker is an ES module (it imports a shared chunk).
  worker: { format: 'es' },
  server: {
    host: true,
    port: 5173,
    // Polling makes file watching work through Docker bind mounts on macOS.
    watch: { usePolling: true },
  },
});
