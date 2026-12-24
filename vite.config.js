import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Env variables the app can read. Besides VITE_*, these two exact names. Anything listed here is
  // built into the public page, so never add a real secret.
  envPrefix: ['VITE_', 'OLA_MAPS_KEY', 'FEEDBACK_FORM_URL'],
  server: {
    host: true,
    port: 5173,
    // Polling makes file watching work through Docker bind mounts on macOS.
    watch: { usePolling: true },
  },
});
