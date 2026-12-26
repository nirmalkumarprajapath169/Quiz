import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react()],
  envDir: '..',
  server: { host: '0.0.0.0', proxy: { '/api': 'http://localhost:3000', '/socket.io': { target: 'http://localhost:3000', ws: true } } },
  build: { rollupOptions: { output: { manualChunks(id) { if (/node_modules[\\/](recharts|d3-)/.test(id)) return 'charts'; if (/node_modules[\\/](react|react-dom|scheduler|react-router|@remix-run)/.test(id)) return 'react-vendor'; if (/node_modules[\\/](lucide-react)/.test(id)) return 'icons'; } } } },
  test: { environment: 'jsdom', environmentOptions: { jsdom: { url: 'http://localhost/' } }, globals: true, setupFiles: './src/testSetup.js' }
});
