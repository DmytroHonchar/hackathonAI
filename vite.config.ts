import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development the API server runs on :3001; Vite forwards /api calls to it.
export default defineConfig({
  plugins: [react()],
  optimizeDeps: {
    exclude: ['lucide-react'],
  },
  server: {
    proxy: { '/api': 'http://localhost:3001' },
  },
});
