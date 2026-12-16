import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5179,
    strictPort: false,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3179',
        changeOrigin: true,
      },
      '/mcp': {
        target: 'http://127.0.0.1:3179',
        changeOrigin: true,
      },
    },
  },
});
